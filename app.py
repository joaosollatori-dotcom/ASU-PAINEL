import argparse
import csv
from datetime import date
import io
import os
from html import escape
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit

import psycopg
from psycopg import DataError, IntegrityError
from psycopg.rows import dict_row

ROOT = Path(__file__).resolve().parent
MIGRATIONS = ROOT / 'supabase' / 'migrations'
WRITE_LOCK = 287014315


def connect(dsn):
    db = psycopg.connect(dsn, row_factory=dict_row, connect_timeout=10, autocommit=True)
    try:
        db.execute('SET search_path TO asu')
    except psycopg.Error:
        db.close()
        raise
    return db
CATEGORIES = ('Aluno', 'Responsável', 'Professor', 'Funcionário', 'Fornecedor')
NAV = {
    'inicio': 'Visão geral', 'unidades': 'Unidades', 'pessoas': 'Pessoas',
    'vinculos': 'Responsáveis', 'cargos': 'Cargos e setores', 'equipe': 'Equipe',
    'anos': 'Anos letivos', 'turmas': 'Turmas e vagas', 'disciplinas': 'Disciplinas',
    'matriculas': 'Matrículas', 'diario': 'Diário de classe', 'resultados': 'Resultados',
}
NAV_GROUPS = (
    ('Gestão escolar', ('inicio','unidades','pessoas','vinculos','cargos','equipe')),
    ('Acadêmico', ('anos','turmas','disciplinas','matriculas','diario','resultados')),
    ('Operações', ('acervo','exemplares','emprestimos','materiais','almoxarifado')),
)
NAV.update({
    'acervo': 'Obras', 'exemplares': 'Exemplares', 'emprestimos': 'Empréstimos',
    'materiais': 'Materiais', 'almoxarifado': 'Almoxarifado',
})
CATALOG = {
    'unidades': ('units', [('name','Nome','text'), ('address','Endereço','optional'), ('logo','URL da logomarca','optional')]),
    'pessoas': ('people', [('name','Nome','text'), ('category','Categoria',CATEGORIES),
        ('email','E-mail','optional'), ('phone','Celular','optional'), ('birth','Nascimento','date'),
        ('education','Formação','optional'), ('contract','Regime de contratação','optional')]),
    'vinculos': ('guardians', [('student','Aluno','@students'), ('guardian','Responsável','@guardian_people'),
        ('relationship','Parentesco ou vínculo','text')]),
    'cargos': ('roles', [('name','Cargo','text'), ('sector','Setor','@sectors'),
        ('parent','Reporta a','?roles'), ('scope','Abrangência',('Unidade','Rede'))]),
    'equipe': ('assignments', [('person','Profissional','@staff'), ('role','Cargo','@roles'),
        ('job','Função profissional','optional')]),
    'anos': ('years', [('name','Ano letivo','text'), ('periods','Etapas avaliativas','number'),
        ('min_grade','Média mínima (0–10)','decimal'), ('min_attendance','Frequência mínima (%)','decimal')]),
    'turmas': ('classes', [('name','Turma','text'), ('year','Ano letivo','@years'), ('course','Curso','text'),
        ('stage','Etapa de ensino','text'), ('grade','Série','text'), ('shift','Turno','text'),
        ('capacity','Capacidade','number')]),
    'disciplinas': ('subjects', [('name','Disciplina','text'), ('class','Turma','@classes'),
        ('teacher','Professor','?teachers')]),
    'acervo': ('books', [('name','Título','text'), ('author','Autor','text'),
        ('publisher','Editora','optional'), ('media','Mídia','optional'),
        ('language','Idioma','optional'), ('collection','Coleção','optional'),
        ('subject','Assunto ou gênero','optional'), ('digital_url','Link digital','optional'),
        ('video_url','Link de vídeo','optional')]),
    'exemplares': ('book_copies', [('name','Número de tombo','text'), ('book','Obra','@books')]),
    'materiais': ('stock_items', [('name','Material','text'), ('code','Código','text'),
        ('measure','Unidade de medida','text')]),
}
GLOBAL = {'units', 'roles', 'sectors'}
ENROLLMENT_STATUS = ('Ativa', 'Cancelada', 'Transferida', 'Evadida')


def esc(value):
    return escape(str(value if value is not None else ''), quote=True)


def table(headers, rows):
    body = ''.join('<tr>' + ''.join(f'<td>{cell}</td>' for cell in row) + '</tr>' for row in rows)
    if not body:
        body = f'<tr><td colspan="{len(headers)}">Nenhum registro.</td></tr>'
    return '<table><thead><tr>' + ''.join(f'<th>{esc(h)}</th>' for h in headers) + '</tr></thead><tbody>' + body + '</tbody></table>'


class Panel:
    def __init__(self, db, unit):
        self.db = db
        self.unit = unit

    def all(self, sql, *args):
        return self.db.execute(sql, args).fetchall()

    def one(self, sql, *args):
        return self.db.execute(sql, args).fetchone()

    def records(self, source):
        if source in {'students','guardian_people','teachers','staff'}:
            category = {'students':'Aluno','guardian_people':'Responsável','teachers':'Professor'}.get(source)
            if category:
                return self.all('SELECT * FROM people WHERE unit=%s AND category=%s ORDER BY name', self.unit, category)
            return self.all("SELECT * FROM people WHERE unit=%s AND category IN ('Professor','Funcionário') ORDER BY name", self.unit)
        if source in GLOBAL:
            return self.all(f'SELECT * FROM {source} ORDER BY name')
        if source in {'assignments','guardians'}:
            return self.all(f'SELECT * FROM {source} WHERE unit=%s ORDER BY id', self.unit)
        return self.all(f'SELECT * FROM {source} WHERE unit=%s ORDER BY name', self.unit)

    def options(self, source):
        if source == 'classes':
            return [(row['id'], f"{row['name']} — {row['year_name']}") for row in self.all(
                'SELECT c.*, y.name year_name FROM classes c JOIN years y ON y.id=c.year WHERE c.unit=%s ORDER BY y.name DESC,c.name', self.unit)]
        return [(row['id'], row['name']) for row in self.records(source)]

    def url(self, page, **params):
        return '/?' + urlencode({'unit': self.unit, 'page': page, **params})

    def link(self, page, label, **params):
        return f'<a href="{esc(self.url(page, **params))}">{esc(label)}</a>'

    def field(self, name, label, kind='text', value=''):
        if isinstance(kind, tuple):
            options = [(item, item) for item in kind]
            required = True
        elif kind.startswith(('@','?')):
            options = self.options(kind[1:])
            required = kind.startswith('@')
        else:
            input_type = {'number':'number','decimal':'number','date':'date'}.get(kind, 'text')
            step = ' step="any"' if kind == 'decimal' else ''
            required = ' required' if kind not in ('optional','date') else ''
            return f'<label>{esc(label)}<input name="{name}" type="{input_type}" value="{esc(value)}"{step}{required}></label>'
        return self.select(name, label, options, value, required)

    def select(self, name, label, options, value='', required=True):
        tags = ['<option value="">Selecione</option>']
        for key, caption in options:
            selected = ' selected' if str(key) == str(value) else ''
            tags.append(f'<option value="{esc(key)}"{selected}>{esc(caption)}</option>')
        return f'<label>{esc(label)}<select name="{name}"{" required" if required else ""}>' + ''.join(tags) + '</select></label>'

    def form(self, page, fields, action='save', label='Salvar', **hidden):
        inputs = ''.join(f'<input type="hidden" name="{esc(k)}" value="{esc(v)}">' for k,v in {'action': action, **hidden}.items())
        return f'<form class="panel" method="post" action="{esc(self.url(page))}">{inputs}{fields}<button>{esc(label)}</button></form>'

    def row(self, table_name, identifier):
        if table_name in GLOBAL:
            row = self.one(f'SELECT * FROM {table_name} WHERE id=%s', identifier)
        else:
            row = self.one(f'SELECT * FROM {table_name} WHERE id=%s AND unit=%s', identifier, self.unit)
        if row is None:
            raise ValueError('Registro indisponível nesta unidade.')
        return row

    def catalog_view(self, page, params):
        source, fields = CATALOG[page]
        identifier = params.get('edit')
        record = self.row(source, identifier) if identifier else {}
        controls = ''.join(self.field(key, label, kind, record[key] if record else '') for key,label,kind in fields)
        rows = self.records(source)
        filters = ''
        if page == 'pessoas':
            term = params.get('q','').strip().casefold()
            mode = params.get('filter','')
            tokens = {}
            for person in rows:
                for key in ('email','phone'):
                    value = (person[key] or '').strip().casefold()
                    if value:
                        token = (key, value)
                        tokens[token] = tokens.get(token, 0) + 1
            rows = [person for person in rows if
                    (not term or any(term in (person[key] or '').casefold() for key in ('name','email','phone','category')))
                    and (mode != 'email' or not person['email'])
                    and (mode != 'phone' or not person['phone'])
                    and (mode != 'duplicate' or any(tokens.get((key,(person[key] or '').strip().casefold()),0)>1 for key in ('email','phone')))]
            filters = f'<form class="actions"><input type="hidden" name="unit" value="{self.unit}"><input type="hidden" name="page" value="pessoas">' + self.field('q','Pesquisa','optional',params.get('q','')) + self.select('filter','Filtro',[('email','Sem e-mail'),('phone','Sem celular'),('duplicate','Contato duplicado')],mode,False) + '<button>Filtrar</button></form>'
        captions = {key: dict(self.options(kind[1:])) for key,_,kind in fields if isinstance(kind,str) and kind.startswith(('@','?'))}
        if page == 'acervo':
            term = params.get('q','').strip().casefold()
            rows = [row for row in rows if any(term in (row[key] or '').casefold()
                    for key in ('name','author','subject'))]
            filters = self.filter_form(page, self.field('q','Título, autor ou assunto','optional',params.get('q','')))
        if page == 'vinculos':
            captions['student'].update((r['id'],r['name']) for r in self.all(
                'SELECT p.id,p.name FROM guardians g JOIN people p ON p.id=g.student WHERE g.unit=%s',self.unit
            ))
        lines = []
        for row in rows:
            cells = [esc(captions[key].get(row[key],'')) if key in captions else esc(row[key]) for key,_,_ in fields]
            if page == 'turmas':
                occupied = self.one("SELECT count(*) AS total FROM enrollments WHERE class=%s AND status='Ativa'",row['id'])["total"]
                cells.append(esc(max(0,row['capacity']-occupied)))
            action = self.link(page,'Editar',edit=row['id'])
            if page == 'acervo':
                for key, label in (('digital_url','Abrir obra'),('video_url','Ver vídeo')):
                    value = row[key]
                    if value and urlsplit(value).scheme in ('http','https'):
                        action += f' · <a href="{esc(value)}" target="_blank" rel="noopener noreferrer">{label}</a>'
                action += ' · ' + self.link(page,'Excluir',remove=row['id'])
            lines.append(cells + [action])
        headers = [label for _,label,_ in fields] + (['Vagas livres'] if page == 'turmas' else []) + ['Ações']
        extra = self.form(page,self.field('name','Novo setor'),action='sector',label='Cadastrar setor') if page == 'cargos' else ''
        if page == 'acervo' and params.get('remove'):
            book = self.row('books',params['remove'])
            return '<p>Excluir a obra <strong>' + esc(book['name']) + '</strong>?</p>' + self.form(
                page,'',action='delete',label='Confirmar exclusão',id=book['id'])
        return f'<h2>{"Editar registro" if identifier else "Novo registro"}</h2>' + self.form(page,controls,id=identifier or '') + extra + filters + table(headers,lines)

    def save_catalog(self, page, data):
        if page == 'acervo' and data.get('action') == 'delete':
            book = self.row('books',data.get('id'))
            if self.one('SELECT 1 FROM book_copies WHERE book=%s', book['id']):
                raise ValueError('Esta obra tem exemplares cadastrados.')
            self.db.execute('DELETE FROM books WHERE id=%s', (book['id'],))
            return
        if page == 'cargos' and data.get('action') == 'sector':
            name = data.get('name','').strip()
            if not name:
                raise ValueError('Informe o nome do setor.')
            self.db.execute('INSERT INTO sectors(name) VALUES (%s)',(name,))
            return
        source, fields = CATALOG[page]
        identifier = data.get('id')
        existing = self.row(source, identifier) if identifier else None
        values = {}
        for key,label,kind in fields:
            value = data.get(key,'').strip()
            if isinstance(kind, tuple):
                if value not in kind:
                    raise ValueError(f'Selecione uma opção válida para {label}.')
            elif kind.startswith(('@','?')):
                if value or kind.startswith('@'):
                    value = int(value)
                    if value not in dict(self.options(kind[1:])):
                        raise ValueError(f'Selecione um registro válido para {label}.')
                else:
                    value = None
            elif kind == 'number':
                value = int(value)
            elif kind == 'decimal':
                value = float(value.replace(',','.'))
            elif kind == 'text' and not value:
                raise ValueError(f'Preencha {label}.')
            values[key] = value
        if source == 'books':
            for key in ('digital_url','video_url'):
                if values[key]:
                    url = urlsplit(values[key])
                    if url.scheme not in ('http','https') or not url.netloc:
                        raise ValueError('Informe um link completo começando por http:// ou https://.')
        if source == 'book_copies' and existing and values['book'] != existing['book']:
            if self.one('SELECT 1 FROM book_loans WHERE copy=%s', existing['id']):
                raise ValueError('O exemplar tem empréstimos registrados e deve permanecer vinculado à obra.')
        if source == 'roles':
            parent = values['parent']
            while parent is not None:
                if existing and parent == existing['id']:
                    raise ValueError('A hierarquia do cargo contém um ciclo.')
                parent = self.row('roles',parent)['parent']
        if source == 'people' and existing and values['category'] != existing['category']:
            raise ValueError('A categoria de uma pessoa cadastrada é fixa.')
        if source == 'years' and existing and values['periods'] != existing['periods']:
            used = self.one('SELECT 1 FROM classes c WHERE c.year=%s AND (EXISTS (SELECT 1 FROM closures z WHERE z.class=c.id) OR EXISTS (SELECT 1 FROM enrollments e JOIN marks m ON m.enrollment=e.id WHERE e.class=c.id))', existing['id'])
            if used:
                raise ValueError('As etapas estão fixadas após o primeiro lançamento ou fechamento.')
        if source == 'years' and existing and (
            values['min_grade'] != existing['min_grade'] or values['min_attendance'] != existing['min_attendance']
        ) and self.one('SELECT 1 FROM closures z JOIN classes c ON c.id=z.class WHERE c.year=%s',existing['id']):
            raise ValueError('Os critérios ficam fixos após o primeiro fechamento.')
        if source == 'classes' and existing:
            if values['year'] != existing['year'] and self.one('SELECT 1 FROM enrollments WHERE class=%s',existing['id']):
                raise ValueError('A turma já tem matrículas neste ano letivo.')
            occupied = self.one("SELECT count(*) AS total FROM enrollments WHERE class=%s AND status='Ativa'",existing['id'])["total"]
            if values['capacity'] < occupied:
                raise ValueError('A capacidade deve comportar as matrículas ativas.')
        if source == 'subjects' and existing and values['class'] != existing['class']:
            raise ValueError('Cadastre uma disciplina na turma de destino.')
        if source == 'subjects' and not existing and self.one('SELECT 1 FROM closures WHERE class=%s',values['class']):
            raise ValueError('A turma possui etapa fechada.')
        if existing:
            setters = ','.join(f'{key}=%s' for key in values)
            self.db.execute(f'UPDATE {source} SET {setters} WHERE id=%s', (*values.values(), identifier))
        else:
            if source not in GLOBAL:
                values['unit'] = self.unit
            placeholders = ','.join('%s' for _ in values)
            self.db.execute(f'INSERT INTO {source} ({",".join(values)}) VALUES ({placeholders})',tuple(values.values()))

    def enrollments(self):
        return self.all('''SELECT e.*, p.name student_name, c.name class_name, y.name year_name
            FROM enrollments e JOIN people p ON p.id=e.student JOIN classes c ON c.id=e.class
            JOIN years y ON y.id=e.year WHERE e.unit=%s ORDER BY y.name DESC,p.name''',self.unit)

    def enrollment_view(self, params):
        edit = self.row('enrollments',params['edit']) if params.get('edit') else None
        if edit:
            fields = self.field('class','Turma','@classes',edit['class']) + self.field('origin','Origem','text',edit['origin']) + self.field('status','Situação',ENROLLMENT_STATUS,edit['status'])
            form = self.form('matriculas',fields,label='Atualizar matrícula',id=edit['id'])
        else:
            fields = self.field('student','Aluno','@students') + self.field('class','Turma','@classes') + self.field('origin','Origem','text','Secretaria')
            form = self.form('matriculas',fields,label='Matricular')
        records = self.enrollments()
        active = [(e['id'],f"{e['student_name']} — {e['year_name']} / {e['class_name']}") for e in records if e['status']=='Ativa']
        renew = self.form('matriculas', self.select('previous','Matrícula anterior',active)+self.field('class','Nova turma','@classes'),action='renew',label='Rematricular')
        destinations = self.all('SELECT c.id,c.name,u.name unit_name,y.name year_name FROM classes c JOIN units u ON u.id=c.unit JOIN years y ON y.id=c.year WHERE c.unit<>%s ORDER BY u.name,y.name,c.name',self.unit)
        transfer = self.form('matriculas',self.select('previous','Matrícula de origem',active)+self.select('class','Turma de destino',[(r['id'],f"{r['unit_name']} — {r['year_name']} / {r['name']}") for r in destinations]),action='transfer',label='Transferir unidade')
        rows = []
        for e in records:
            action = self.link('matriculas','Editar',edit=e['id'])
            if e['previous'] and e['origin'] == 'Rematrícula' and e['status'] == 'Ativa':
                action += ' · ' + self.link('matriculas','Desfazer rematrícula',undo=e['id'])
            rows.append([esc(e[k]) for k in ('student_name','year_name','class_name','origin','status')] + [action])
        undo = ''
        if params.get('undo'):
            record = self.row('enrollments',params['undo'])
            student = self.one('SELECT name FROM people WHERE id=%s',record['student'])
            undo = '<h2>Desfazer rematrícula de ' + esc(student['name']) + '</h2>' + self.form('matriculas','',action='undo',label='Confirmar cancelamento',id=record['id'])
        return undo + '<h2>Matrícula</h2>' + form + '<h2>Rematrícula em outro ano</h2>' + renew + '<h2>Transferência entre unidades</h2>' + transfer + '<p>' + self.link('matriculas','Exportar matrículas em CSV',export='csv') + '</p>' + table(['Aluno','Ano','Turma','Origem','Situação','Ações'],rows)

    def check_seat(self, classroom, exclude=0):
        if self.one('SELECT 1 FROM closures WHERE class=%s',classroom['id']):
            raise ValueError('A turma tem etapa fechada e está indisponível para novas enturmações.')
        occupied = self.one("SELECT count(*) AS total FROM enrollments WHERE class=%s AND status='Ativa' AND id<>%s",classroom['id'],exclude)["total"]
        if occupied >= classroom['capacity']:
            raise ValueError('A turma está sem vagas.')

    def save_enrollment(self, data):
        action = data.get('action')
        if action == 'undo':
            record = self.row('enrollments',data.get('id'))
            if record['origin'] != 'Rematrícula' or record['status'] != 'Ativa' or self.one('SELECT 1 FROM marks WHERE enrollment=%s',record['id']):
                raise ValueError('A rematrícula precisa estar ativa e sem lançamentos.')
            if self.one('SELECT 1 FROM enrollments WHERE previous=%s',record['id']):
                raise ValueError('Há uma matrícula posterior vinculada a esta rematrícula.')
            self.db.execute("UPDATE enrollments SET status='Cancelada' WHERE id=%s",(record['id'],))
            return
        previous = self.row('enrollments',data.get('previous')) if action in ('renew','transfer') else None
        if previous and previous['status'] != 'Ativa':
            raise ValueError('A matrícula de origem precisa estar ativa.')
        if action == 'transfer':
            classroom = self.one('SELECT * FROM classes WHERE id=%s AND unit<>%s',data.get('class'),self.unit)
            if not classroom:
                raise ValueError('Selecione uma turma de outra unidade.')
            origin_year = self.row('years',previous['year'])
            target_year = self.one('SELECT * FROM years WHERE id=%s',classroom['year'])
            if origin_year['name'] != target_year['name']:
                raise ValueError('Selecione uma turma do mesmo ano letivo para transferir.')
            self.check_seat(classroom)
            student = self.row('people', previous['student'])
            self.db.execute("UPDATE enrollments SET status='Transferida' WHERE id=%s",(previous['id'],))
            self.db.execute('UPDATE people SET unit=%s WHERE id=%s',(classroom['unit'],student['id']))
            for guardian in self.all(
                'SELECT p.*,g.relationship FROM guardians g JOIN people p ON p.id=g.guardian WHERE g.student=%s AND g.unit=%s',
                student['id'],self.unit
            ):
                existing = self.one(
                    "SELECT id FROM people WHERE unit=%s AND category='Responsável' AND name=%s AND coalesce(email,'')=%s AND coalesce(phone,'')=%s",
                    classroom['unit'],guardian['name'],guardian['email'] or '',guardian['phone'] or ''
                ) if guardian['email'] or guardian['phone'] else None
                identifier = existing['id'] if existing else self.db.execute(
                    'INSERT INTO people(unit,name,category,email,phone,birth) VALUES (%s,%s,%s,%s,%s,%s) RETURNING id',
                    (classroom['unit'],guardian['name'],guardian['category'],guardian['email'],guardian['phone'],guardian['birth'])
                ).fetchone()['id']
                self.db.execute(
                    'INSERT INTO guardians(unit,student,guardian,relationship) VALUES (%s,%s,%s,%s) ON CONFLICT (student,guardian) DO NOTHING',
                    (classroom['unit'],student['id'],identifier,guardian['relationship'])
                )
            self.db.execute("INSERT INTO enrollments(unit,student,class,year,origin,status,previous) VALUES (%s,%s,%s,%s,'Transferência','Ativa',%s)",
                            (classroom['unit'],student['id'],classroom['id'],classroom['year'],previous['id']))
            return
        classroom = self.row('classes',data.get('class'))
        if data.get('id'):
            record = self.row('enrollments',data['id'])
            status = data.get('status')
            origin = data.get('origin','').strip()
            if status not in ENROLLMENT_STATUS or not origin or classroom['year'] != record['year']:
                raise ValueError('Informe uma situação e mantenha o ano letivo da matrícula.')
            if record['status'] == 'Transferida' and status != 'Transferida':
                raise ValueError('Uma matrícula transferida permanece no histórico da unidade de origem.')
            if classroom['id'] != record['class'] and self.one('SELECT 1 FROM marks WHERE enrollment=%s',record['id']):
                raise ValueError('A transferência de turma exige uma matrícula sem lançamentos.')
            if status == 'Ativa' and (record['status'] != 'Ativa' or classroom['id'] != record['class']):
                self.row('people',record['student'])
                self.check_seat(classroom,record['id'])
            self.db.execute('UPDATE enrollments SET class=%s, origin=%s, status=%s WHERE id=%s',(classroom['id'],origin,status,record['id']))
            return
        student = self.row('people',previous['student'] if previous else data.get('student'))
        origin = 'Rematrícula' if previous else data.get('origin','').strip()
        if student['category'] != 'Aluno' or not origin:
            raise ValueError('Selecione um aluno e informe a origem da matrícula.')
        if previous and previous['year'] == classroom['year']:
            raise ValueError('A rematrícula deve ser feita em outro ano letivo.')
        self.check_seat(classroom)
        self.db.execute("INSERT INTO enrollments(unit,student,class,year,origin,status,previous) VALUES (%s,%s,%s,%s,%s,'Ativa',%s)",
                        (self.unit,student['id'],classroom['id'],classroom['year'],origin,previous['id'] if previous else None))

    def class_picker(self, page, params):
        return ('<form class="actions"><input type="hidden" name="unit" value="' + str(self.unit) +
                '"><input type="hidden" name="page" value="' + page + '">' +
                self.field('class','Turma','@classes',params.get('class','')) + '<button>Consultar</button></form>')

    def class_students(self, class_id, active_only=False):
        sql = 'SELECT e.*, p.name FROM enrollments e JOIN people p ON p.id=e.student WHERE e.class=%s'
        if active_only:
            sql += " AND e.status='Ativa'"
        return self.all(sql + ' ORDER BY p.name', class_id)

    def diary_view(self, params):
        content = self.class_picker('diario',params)
        if not params.get('class'):
            return content
        classroom = self.row('classes',params['class'])
        class_id = classroom['id']
        year = self.row('years',classroom['year'])
        students = self.class_students(class_id,True)
        subjects = self.all('SELECT * FROM subjects WHERE class=%s ORDER BY name',class_id)
        closed = {row['period'] for row in self.all('SELECT period FROM closures WHERE class=%s',class_id)}
        opened = [(i,f'{i}ª etapa') for i in range(1,year['periods']+1) if i not in closed]
        content += '<p>Etapas fechadas: ' + (', '.join(map(str,sorted(closed))) or 'nenhuma') + '.</p>'
        if students and subjects and opened:
            fields = self.select('enrollment','Aluno',[(r['id'],r['name']) for r in students],params.get('enrollment',''))
            fields += self.select('subject','Disciplina',[(r['id'],r['name']) for r in subjects],params.get('subject',''))
            fields += self.select('period','Etapa',opened,params.get('period',''))
            current = self.one('SELECT * FROM marks WHERE enrollment=%s AND subject=%s AND period=%s',
                               params.get('enrollment'),params.get('subject'),params.get('period'))
            for key,label,kind in [('grade','Nota (0–10)','decimal'),('lessons','Aulas dadas','number'),('absences','Faltas','number')]:
                fields += self.field(key,label,kind,current[key] if current else '')
            content += '<h2>Lançar nota e frequência</h2>' + self.form('diario',fields,label='Salvar lançamento',**{'class':class_id})
            content += '<h2>Fechamento</h2>' + self.form('diario',self.select('period','Etapa a fechar',opened),action='close',label='Validar e fechar etapa',**{'class':class_id})
        if not students or not subjects:
            content += '<p>Cadastre disciplinas e matrículas ativas para lançar o diário.</p>'
        marks = self.all('''SELECT p.name student_name, s.name subject_name, m.*, e.status
            FROM marks m JOIN enrollments e ON e.id=m.enrollment JOIN people p ON p.id=e.student
            JOIN subjects s ON s.id=m.subject WHERE e.class=%s ORDER BY p.name,s.name,m.period''',class_id)
        rows = []
        for mark in marks:
            edit = ''
            if mark['period'] not in closed and mark['status']=='Ativa':
                edit = self.link('diario','Corrigir',**{'class':class_id,'enrollment':mark['enrollment'],'subject':mark['subject'],'period':mark['period']})
            rows.append([esc(mark[key]) for key in ('student_name','subject_name','period','grade','lessons','absences')] + [edit])
        return content + '<h2>Lançamentos</h2>' + table(['Aluno','Disciplina','Etapa','Nota','Aulas','Faltas','Ações'],rows)

    def save_diary(self, data):
        classroom = self.row('classes',data.get('class'))
        class_id = classroom['id']
        year = self.row('years',classroom['year'])
        period = int(data.get('period',''))
        if not 1 <= period <= year['periods']:
            raise ValueError('Selecione uma etapa válida.')
        if self.one('SELECT 1 FROM closures WHERE class=%s AND period=%s',class_id,period):
            raise ValueError('A etapa está fechada.')
        if data.get('action') == 'close':
            students = self.class_students(class_id,True)
            subjects = self.all('SELECT id FROM subjects WHERE class=%s',class_id)
            if not students or not subjects:
                raise ValueError('A turma precisa de alunos ativos e disciplinas.')
            missing = self.one("""SELECT count(*) AS total FROM enrollments e JOIN subjects s ON s.class=e.class
                LEFT JOIN marks m ON m.enrollment=e.id AND m.subject=s.id AND m.period=%s
                WHERE e.class=%s AND e.status='Ativa' AND m.enrollment IS NULL""",period,class_id)["total"]
            if missing:
                raise ValueError(f'Faltam {missing} lançamento(s) para fechar a etapa.')
            self.db.execute('INSERT INTO closures (class,period) VALUES (%s,%s)',(class_id,period))
            return
        enrollment = self.row('enrollments',data.get('enrollment'))
        subject = self.row('subjects',data.get('subject'))
        if enrollment['status'] != 'Ativa' or enrollment['class'] != class_id or subject['class'] != class_id:
            raise ValueError('Selecione uma matrícula ativa e uma disciplina desta turma.')
        grade = float(data.get('grade','').replace(',','.'))
        lessons = int(data.get('lessons',''))
        absences = int(data.get('absences',''))
        if not (0 <= grade <= 10 and lessons > 0 and 0 <= absences <= lessons):
            raise ValueError('A nota deve estar entre 0 e 10, e as faltas entre zero e o total de aulas.')
        self.db.execute('''INSERT INTO marks VALUES (%s,%s,%s,%s,%s,%s)
            ON CONFLICT(enrollment,subject,period) DO UPDATE SET
            grade=excluded.grade,lessons=excluded.lessons,absences=excluded.absences''',
            (enrollment['id'],subject['id'],period,grade,lessons,absences))

    def student_result(self, enrollment, subjects, year, closed):
        results = []
        marks = self.all('SELECT * FROM marks WHERE enrollment=%s ORDER BY period',enrollment['id'])
        for subject in subjects:
            periods = {m['period']:m for m in marks if m['subject']==subject['id']}
            grades = [m['grade'] for m in periods.values()]
            lessons = sum(m['lessons'] for m in periods.values())
            absences = sum(m['absences'] for m in periods.values())
            mean = sum(grades)/len(grades) if grades else None
            attendance = 100*(lessons-absences)/lessons if lessons else None
            result = 'Em andamento'
            if enrollment['status'] != 'Ativa':
                result = enrollment['status']
            elif len(closed) == year['periods'] and len(periods) == year['periods']:
                result = 'Aprovado' if mean >= year['min_grade'] and attendance >= year['min_attendance'] else 'Reprovado'
            results.append((subject['name'],periods,mean,attendance,result))
        return results

    def results_view(self, params):
        view = self.class_picker('resultados',params)
        if not params.get('class'):
            return view
        classroom = self.row('classes',params['class'])
        students = self.class_students(classroom['id'])
        year = self.row('years',classroom['year'])
        subjects = self.all('SELECT * FROM subjects WHERE class=%s ORDER BY name',classroom['id'])
        closed = self.all('SELECT period FROM closures WHERE class=%s',classroom['id'])
        if params.get('enrollment'):
            student = self.row('enrollments',params['enrollment'])
            if student['class'] != classroom['id']:
                raise ValueError('A matrícula está em outra turma.')
            name = self.one('SELECT name FROM people WHERE id=%s',student['student'])['name']
            unit = self.row('units',self.unit)
            details = self.student_result(student,subjects,year,closed)
            headers = ['Disciplina'] + [f'{i}ª etapa (nota / faltas)' for i in range(1,year['periods']+1)] + ['Média','Frequência','Situação']
            rows = []
            for subject,periods,mean,attendance,result in details:
                stages = [f"{m['grade']:g} / {m['absences']}" if (m := periods.get(i)) else '—' for i in range(1,year['periods']+1)]
                rows.append([esc(subject),*stages,f'{mean:.2f}' if mean is not None else '—',
                             f'{attendance:.2f}%' if attendance is not None else '—',esc(result)])
            return ('<h2>Boletim de ' + esc(name) + '</h2><p>' + esc(unit['name']) + ' · ' +
                    esc(year['name']) + ' · ' + esc(classroom['name']) + '</p><p>Situação final: ' +
                    esc(self.final_status(student,details)) + '</p>' + table(headers,rows) +
                    '<div class="actions"><button onclick="window.print()">Imprimir boletim</button>' +
                    self.link('resultados','Voltar à turma',**{'class':classroom['id']}) + '</div>')
        subject_filter = params.get('subject','')
        rows = []
        for student in students:
            details = self.student_result(student,subjects,year,closed)
            columns = [esc(student['name']),esc(self.final_status(student,details))]
            if subject_filter:
                subject = next((detail for item,detail in zip(subjects,details) if str(item['id'])==subject_filter),None)
                if subject is None:
                    raise ValueError('Selecione uma disciplina desta turma.')
                _,_,mean,attendance,result = subject
                columns += [f'{mean:.2f}' if mean is not None else '—',f'{attendance:.2f}%' if attendance is not None else '—',esc(result)]
            rows.append(columns + [self.link('resultados','Boletim',**{'class':classroom['id'],'enrollment':student['id']})])
        filters = ('<form class="actions"><input type="hidden" name="unit" value="' + str(self.unit) +
                   '"><input type="hidden" name="page" value="resultados"><input type="hidden" name="class" value="' +
                   str(classroom['id']) + '">' + self.select('subject','Desempenho por disciplina',[(r['id'],r['name']) for r in subjects],subject_filter,False) +
                   '<button>Filtrar</button></form>')
        return view + filters + table(['Aluno','Resultado da turma'] + (['Média','Frequência','Resultado da disciplina'] if subject_filter else []) + ['Documento'],rows)

    @staticmethod
    def final_status(student, details):
        if student['status'] != 'Ativa':
            return student['status']
        results = {detail[-1] for detail in details}
        if not results or 'Em andamento' in results:
            return 'Em andamento'
        return 'Reprovado' if 'Reprovado' in results else 'Aprovado'

    def filter_form(self, page, fields):
        return (f'<form class="actions" method="get"><input type="hidden" name="unit" value="{self.unit}">'
                f'<input type="hidden" name="page" value="{page}">{fields}<button>Filtrar</button></form>')

    def loans_view(self, params):
        fields = self.field('barcode','Número de tombo') + self.field('student','Aluno','@students')
        fields += '<label>Devolução prevista<input type="date" name="due_on" required></label>'
        form = self.form('emprestimos',fields,label='Registrar empréstimo')
        search = self.filter_form('emprestimos', self.field('q','Aluno, obra ou tombo','optional',params.get('q','')) +
                                  self.select('status','Situação',[('open','Em aberto'),('late','Atrasados'),('returned','Devolvidos')],params.get('status',''),False))
        records = self.all("""SELECT l.*, p.name AS student_name, b.name AS title, c.name AS barcode,
            l.due_on < (now() AT TIME ZONE 'America/Rio_Branco')::date AS overdue
            FROM book_loans l JOIN people p ON p.id=l.student
            JOIN book_copies c ON c.id=l.copy JOIN books b ON b.id=c.book
            WHERE l.unit=%s ORDER BY l.loaned_at DESC, l.id DESC""", self.unit)
        term = params.get('q','').strip().casefold()
        rows = []
        for record in records:
            returned = record['returned_at'] is not None
            status = 'returned' if returned else 'late' if record['overdue'] else 'open'
            match = params.get('status','')
            if match and match != status and not (match == 'open' and status == 'late'):
                continue
            if not any(term in record[key].casefold() for key in ('student_name','title','barcode')):
                continue
            label = {'returned':'Devolvido','late':'Atrasado','open':'Em aberto'}[status]
            action = '' if returned else self.form('emprestimos','',action='return',label='Devolver',id=record['id'])
            rows.append([esc(record[key]) for key in ('barcode','title','student_name','due_on')] +
                        [esc(record['returned_at'].date() if returned else ''),label,action])
        return form + '<h2>Histórico de empréstimos</h2>' + search + table(
            ['Tombo','Obra','Aluno','Devolução prevista','Devolvido em','Situação','Ação'],rows)

    def save_loan(self, data):
        if data.get('action') == 'return':
            loan = self.row('book_loans',data.get('id'))
            if loan['returned_at']:
                raise ValueError('Este exemplar já foi devolvido.')
            self.db.execute('UPDATE book_loans SET returned_at=now() WHERE id=%s',(loan['id'],))
            return
        barcode = data.get('barcode','').strip()
        copy = self.one('SELECT id FROM book_copies WHERE unit=%s AND name=%s',self.unit,barcode)
        if not copy:
            raise ValueError('Número de tombo indisponível nesta unidade.')
        student = self.row('people',data.get('student'))
        if student['category'] != 'Aluno':
            raise ValueError('Selecione um aluno.')
        if self.one('SELECT 1 FROM book_loans WHERE copy=%s AND returned_at IS NULL',copy['id']):
            raise ValueError('Este exemplar já está emprestado.')
        due_on = date.fromisoformat(data.get('due_on',''))
        today = self.one("SELECT (now() AT TIME ZONE 'America/Rio_Branco')::date AS today")['today']
        if due_on < today:
            raise ValueError('O prazo de devolução deve ser hoje ou uma data futura.')
        self.db.execute('INSERT INTO book_loans(unit,copy,student,due_on) VALUES (%s,%s,%s,%s)',
                        (self.unit,copy['id'],student['id'],due_on))

    def stock_view(self, params):
        fields = self.field('item','Material','@stock_items') + self.field('direction','Movimento',('Entrada','Saída'))
        fields += self.field('quantity','Quantidade','number') + self.field('note','Referência ou motivo','optional')
        form = self.form('almoxarifado',fields,label='Registrar movimento')
        balances = self.all("""SELECT i.name,i.code,i.measure,coalesce(sum(m.delta),0) AS balance
            FROM stock_items i LEFT JOIN stock_movements m ON m.item=i.id
            WHERE i.unit=%s GROUP BY i.id ORDER BY i.name""",self.unit)
        history = self.all("""SELECT i.name,m.delta,m.note,
            to_char(m.created_at AT TIME ZONE 'America/Rio_Branco','DD/MM/YYYY HH24:MI') AS recorded
            FROM stock_movements m JOIN stock_items i ON i.id=m.item
            WHERE m.unit=%s AND (%s::integer IS NULL OR m.item=%s) ORDER BY m.id DESC""",
            self.unit, int(params['item']) if params.get('item') else None,
            int(params['item']) if params.get('item') else None)
        filters = self.filter_form('almoxarifado',self.field('item','Material','?stock_items',params.get('item','')))
        rows = [[r['recorded'],esc(r['name']),'Entrada' if r['delta'] > 0 else 'Saída',
                 str(abs(r['delta'])),esc(r['note'])] for r in history]
        return (form + '<h2>Saldo por material</h2>' +
                table(['Código','Material','Unidade de medida','Saldo'],[[esc(r[k]) for k in ('code','name','measure','balance')] for r in balances]) +
                '<h2>Histórico de movimentações</h2>' + filters + table(['Data','Material','Movimento','Quantidade','Referência'],rows))

    def save_stock(self, data):
        item = self.row('stock_items',data.get('item'))
        direction = data.get('direction')
        quantity = int(data.get('quantity',''))
        if quantity <= 0 or direction not in ('Entrada','Saída'):
            raise ValueError('Informe um movimento e uma quantidade positiva.')
        if direction == 'Saída':
            balance = self.one('SELECT coalesce(sum(delta),0) AS total FROM stock_movements WHERE item=%s',item['id'])['total']
            if quantity > balance:
                raise ValueError(f'Saldo insuficiente. Disponível: {balance}.')
            quantity = -quantity
        self.db.execute('INSERT INTO stock_movements(unit,item,delta,note) VALUES (%s,%s,%s,%s)',
                        (self.unit,item['id'],quantity,data.get('note','').strip()))

    def dashboard(self):
        rows = self.all("""SELECT u.name,
            (SELECT count(*) FROM people p WHERE p.unit=u.id AND p.category='Aluno') students,
            (SELECT count(*) FROM classes c WHERE c.unit=u.id) classes,
            (SELECT count(*) AS total FROM enrollments e WHERE e.unit=u.id AND e.status='Ativa') enrollments,
            (SELECT count(*) FROM subjects s WHERE s.unit=u.id AND s.teacher IS NULL) unassigned
            FROM units u ORDER BY u.id""")
        metrics = (
            ('students','Alunos cadastrados','pessoas'),
            ('classes','Turmas','turmas'),
            ('enrollments','Matrículas ativas','matriculas'),
            ('unassigned','Disciplinas sem professor','disciplinas'),
        )
        cards = ''.join(
            '<article class="metric"><span>' + esc(label) + '</span><strong>' +
            str(sum(row[key] for row in rows)) + '</strong>' + self.link(page,'Consultar') + '</article>'
            for key,label,page in metrics
        )
        values = [[esc(row['name']), *(str(row[key]) for key,_,_ in metrics)] for row in rows]
        shortcuts = ''.join(self.link(page,label) for page,label in (
            ('matriculas','Registrar matrícula'),('diario','Abrir diário de classe'),
            ('emprestimos','Registrar empréstimo'),('almoxarifado','Movimentar estoque')
        ))
        return ('<section class="overview" aria-label="Indicadores da rede">' + cards + '</section>' +
                '<section class="dashboard-block"><h2>Resumo por unidade</h2>' +
                table(['Unidade',*(label for _,label,_ in metrics)],values) + '</section>' +
                '<section class="dashboard-block"><h2>Ações rápidas</h2><div class="shortcuts">' +
                shortcuts + '</div></section>')

    def render(self, page, content, message='', error=False):
        unit = self.row('units',self.unit)
        nav = ''.join(
            f'<section class="nav-group"><h2>{esc(title)}</h2>' +
            ''.join(f'<a href="{esc(self.url(key))}"' +
                    (' aria-current="page"' if key == page else '') +
                    f'>{esc(NAV[key])}</a>' for key in pages) + '</section>'
            for title,pages in NAV_GROUPS
        )
        school_options = ''.join(
            f'<option value="{row["id"]}"' +
            (' selected' if row['id'] == self.unit else '') +
            f'>{esc(row["name"])}</option>' for row in self.records('units')
        )
        alert = f'<p class="notice{"" if error else " success"}" role="status">{esc(message)}</p>' if message else ''
        return f"""<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{esc(NAV[page])} | Painel ASU</title><link rel="stylesheet" href="/style.css">
</head>
<body>
<div class="layout">
  <aside class="sidebar">
    <a class="brand" href="{esc(self.url('inicio'))}"><span class="brand-mark">ASU</span><strong>Painel ASU</strong></a>
    <nav aria-label="Menu principal">{nav}</nav>
  </aside>
  <div class="workspace">
    <header class="topbar">
      <span class="current-school">{esc(unit["name"])}</span>
      <form class="school-switch" method="get">
        <input type="hidden" name="page" value="{page}">
        <label for="unit-picker">Unidade</label><select id="unit-picker" name="unit">{school_options}</select>
        <button type="submit">Trocar</button>
      </form>
    </header>
    <main><h1>{esc(NAV[page])}</h1>{alert}{content}</main>
  </div>
</div>
</body>
</html>"""


def parsed(query):
    return {key:values[-1] for key,values in parse_qs(query,keep_blank_values=True).items()}


class Handler(BaseHTTPRequestHandler):
    def send_content(self, content, content_type, status=200, filename=None):
        body = content.encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type',content_type)
        self.send_header('Content-Length',str(len(body)))
        if filename:
            self.send_header('Content-Disposition',f'attachment; filename="{filename}"')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.handle_panel()

    def do_POST(self):
        self.handle_panel(post=True)

    def handle_panel(self, post=False):
        url = urlsplit(self.path)
        if url.path == '/style.css' and not post:
            return self.send_content((ROOT/'style.css').read_text(), 'text/css; charset=utf-8')
        if url.path != '/':
            return self.send_error(404)
        params = parsed(url.query)
        page = params.get('page','inicio')
        if page not in NAV:
            return self.send_error(404)
        try:
            unit_id = int(params.get('unit','1'))
        except ValueError:
            return self.send_error(404,'Unidade indisponível')
        with connect(self.server.dsn) as db:
            unit = db.execute('SELECT id FROM units WHERE id=%s',(unit_id,)).fetchone()
            if unit is None:
                return self.send_error(404,'Unidade indisponível')
            panel = Panel(db,unit['id'])
            try:
                if post:
                    data = parsed(self.rfile.read(int(self.headers.get('Content-Length',0))).decode('utf-8'))
                    with db.transaction():
                        # Keep seat counts and diary closures consistent across app instances.
                        db.execute('SELECT pg_advisory_xact_lock(%s)', (WRITE_LOCK,))
                        if page in CATALOG:
                            panel.save_catalog(page,data)
                        elif page == 'matriculas':
                            panel.save_enrollment(data)
                        elif page == 'diario':
                            panel.save_diary(data)
                        elif page == 'emprestimos':
                            panel.save_loan(data)
                        elif page == 'almoxarifado':
                            panel.save_stock(data)
                        else:
                            raise ValueError('Operação indisponível.')
                    query = {'saved':1}
                    if page == 'diario':
                        query['class'] = data['class']
                    self.send_response(303)
                    self.send_header('Location',panel.url(page,**query))
                    self.end_headers()
                    return
                if page == 'matriculas' and params.get('export') == 'csv':
                    output = io.StringIO()
                    writer = csv.writer(output,delimiter=';')
                    writer.writerow(['Aluno','Ano','Turma','Origem','Situação'])
                    for row in panel.enrollments():
                        writer.writerow(["'"+v if v.startswith(('=','+','-','@','\t','\r')) else v
                                         for v in (row[key] for key in ('student_name','year_name','class_name','origin','status'))])
                    return self.send_content('\ufeff'+output.getvalue(),'text/csv; charset=utf-8',filename='matriculas-asu.csv')
                if page in CATALOG:
                    content = panel.catalog_view(page,params)
                elif page == 'inicio':
                    content = panel.dashboard()
                else:
                    views = {'matriculas':panel.enrollment_view,'diario':panel.diary_view,'resultados':panel.results_view,
                             'emprestimos':panel.loans_view,'almoxarifado':panel.stock_view}
                    content = views[page](params)
                html = panel.render(page,content,'Operação concluída.' if params.get('saved') else '')
                return self.send_content(html,'text/html; charset=utf-8')
            except (ValueError, DataError, IntegrityError) as error:
                message = str(error)
                if isinstance(error, (DataError, IntegrityError)):
                    message = 'Registro duplicado ou campos fora dos limites permitidos.'
                elif message.startswith(('invalid literal','could not convert')):
                    message = 'Preencha os campos numéricos com valores válidos.'
                back = {'class':data.get('class')} if post and page=='diario' and data.get('class') else {}
                content = '<p>' + panel.link(page,'Voltar',**back) + '</p>'
                return self.send_content(panel.render(page,content,message,True),'text/html; charset=utf-8',400)


def apply_migrations(db):
    db.execute('SELECT pg_advisory_xact_lock(%s)', (WRITE_LOCK,))
    db.execute('CREATE SCHEMA IF NOT EXISTS asu')
    db.execute('REVOKE ALL ON SCHEMA asu FROM PUBLIC')
    db.execute('CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY)')
    for path in sorted(MIGRATIONS.glob('*.sql')):
        if db.execute('SELECT 1 FROM schema_migrations WHERE version=%s', (path.stem,)).fetchone():
            continue
        db.execute(path.read_text(encoding='utf-8'))
        db.execute('INSERT INTO schema_migrations VALUES (%s)', (path.stem,))


def main():
    parser = argparse.ArgumentParser(description='Painel escolar ASU')
    parser.add_argument('--port',type=int,default=8000)
    parser.add_argument('--init-db', action='store_true', help='Aplica as migrações e encerra')
    args = parser.parse_args()
    dsn = os.environ.get('DATABASE_URL')
    if not dsn:
        parser.error('Defina DATABASE_URL com a conexão PostgreSQL do Supabase.')
    try:
        with connect(dsn) as db:
            if args.init_db:
                with db.transaction():
                    apply_migrations(db)
                print('Migrações do Painel ASU aplicadas.')
                return
            db.execute('SELECT id FROM units LIMIT 1')
    except psycopg.Error as error:
        print(f'Falha ao preparar o banco PostgreSQL ({type(error).__name__}).', flush=True)
        if isinstance(error, psycopg.errors.UndefinedTable):
            print('Execute python3 app.py --init-db para preparar o banco.', flush=True)
        raise SystemExit(1) from None
    with HTTPServer(('127.0.0.1',args.port),Handler) as server:
        server.dsn = dsn
        print(f'Painel ASU em http://127.0.0.1:{server.server_port}',flush=True)
        server.serve_forever()


if __name__ == '__main__':
    main()
