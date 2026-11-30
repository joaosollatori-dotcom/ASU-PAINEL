const {test}=require('node:test');
const assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
function serviceSql(file,start){const source=fs.readFileSync(path.join(root,'src/main/java/br/com/asu/painel',file),'utf8');const pos=source.indexOf(start);return source.slice(pos,source.indexOf('"""',pos));}
async function queryNamed(db,sql,params){const names=[];const prepared=sql.replace(/(?<!:):([A-Za-z]\w*)/g,(_,name)=>{if(!names.includes(name))names.push(name);return '$'+(names.indexOf(name)+1);});return db.query(prepared,names.map(name=>params[name]));}
test('migrações preservam registros; notas parciais não aprovam; quantidades mantêm precisão',async()=>{
 const db=new PGlite();try{
 await db.exec('CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);');
 for(const file of fs.readdirSync(path.join(root,'supabase/migrations')).sort()){
   await db.exec('BEGIN;'+fs.readFileSync(path.join(root,'supabase/migrations',file),'utf8')+';COMMIT;');
   if(file==='20261128171100_enrollment_indexes.sql')await db.exec(`SET search_path TO asu;INSERT INTO people(id,unit,name,category,birth) VALUES(1,1,'Participante','Aluno','2010-01-01');INSERT INTO years(id,unit,name,periods,min_grade,min_attendance) VALUES(1,1,'2026',4,6,75);INSERT INTO classes(id,unit,year,name,course,stage,grade,shift,capacity) VALUES(1,1,1,'Grupo','Matemática','','','Tarde',10);INSERT INTO subjects(id,unit,class,name) VALUES(1,1,1,'Matemática');INSERT INTO enrollments(id,unit,student,class,year,origin,status,notes) VALUES(1,1,1,1,1,'Presencial','Ativa','Preservar observação');INSERT INTO stock_items(id,unit,name,code,measure) VALUES(1,1,'Alimento','AL','kg');INSERT INTO stock_movements(unit,item,delta,note) VALUES(1,1,10,'Saldo anterior');`);
 }
 await db.exec('SET search_path TO asu;');
 assert.equal((await db.query('SELECT notes FROM enrollments WHERE id=1')).rows[0].notes,'Preservar observação');
 assert.equal((await db.query('SELECT evaluation_mode FROM classes WHERE id=1')).rows[0].evaluation_mode,'Notas');
 await db.exec(`INSERT INTO stock_movements(unit,item,delta) VALUES(1,1,-0.125),(1,1,0.001);`);
 assert.equal(Number((await db.query('SELECT sum(delta) total FROM stock_movements')).rows[0].total),9.876);
 const results=serviceSql('grades/GradesService.java','SELECT e.id enrollment,p.id student');
 const getResults=async()=>queryNamed(db,results,{unit:1,class:1,grade:6,attendance:75,periods:4});
 assert.equal((await getResults()).rows[0].status,'Sem lançamento');
 await db.exec('INSERT INTO marks VALUES(1,1,1,9,10,0);');assert.equal((await getResults()).rows[0].status,'Parcial');
 await db.exec('INSERT INTO marks VALUES(1,1,2,9,10,0),(1,1,3,9,10,0),(1,1,4,9,10,0);');assert.equal((await getResults()).rows[0].status,'Parcial');
 await db.exec('INSERT INTO closures VALUES(1,1),(1,2),(1,3),(1,4);');assert.equal((await getResults()).rows[0].status,'Aprovado');
 const doc=await db.query("INSERT INTO student_documents(unit,student,document_type,display_name,file_name,size_bytes,content,status) VALUES(1,1,'ID','Documento','anterior.pdf',3,decode('010203','hex'),'Entregue') RETURNING id");
 await db.query("INSERT INTO student_document_versions(document,version,file_name,mime_type,size_bytes,content) SELECT id,version,file_name,mime_type,size_bytes,content FROM student_documents WHERE id=$1",[doc.rows[0].id]);
 await db.query("UPDATE student_documents SET content=decode('040506','hex'),version=version+1 WHERE id=$1",[doc.rows[0].id]);
 assert.equal((await db.query("SELECT encode(content,'hex') bytes FROM student_document_versions")).rows[0].bytes,'010203');
 await db.exec("INSERT INTO meetings(id,unit,class,held_on,topic) VALUES(1,1,1,'2026-11-28','Encontro');INSERT INTO meeting_attendance(meeting,enrollment) VALUES(1,1);");
 assert.equal((await db.query('SELECT status FROM meeting_attendance')).rows[0].status,'Não registrada');
 // Execute the actual query used to enforce the configured document rule.
 const required=serviceSql('enrollment/EnrollmentOperationsService.java','SELECT r.name FROM required_documents');
 // That SQL is in a Java string, not a text block.
 const rule=required.slice(0,required.indexOf('")'));
 await db.exec("INSERT INTO enrollment_applications(id,unit,year,student_name,birth_date,guardian_name,guardian_phone) VALUES(1,1,1,'Participante','2010-01-01','Responsável','000');");
 const before=(await queryNamed(db,rule,{unit:1,application:1})).rows;assert.ok(before.length>0);
 await db.exec("INSERT INTO application_documents(unit,application,document_type,status,notes) SELECT 1,1,name,'Dispensado','Motivo registrado' FROM required_documents WHERE unit=1 AND active AND required;");
 assert.equal((await queryNamed(db,rule,{unit:1,application:1})).rows.length,0);
 const profiles=await db.query("SELECT code FROM access_profiles WHERE active");
 for(const code of ['NETWORK_ADMIN','UNIT_DIRECTOR','SECRETARY','PEDAGOGICAL'])assert.ok(profiles.rows.some(row=>row.code===code),`perfil ${code}`);
 const permissions=await db.query("SELECT code FROM permissions");
 for(const code of ['users.manage','users.approve','network.manage','enrollment.create','academic.read'])assert.ok(permissions.rows.some(row=>row.code===code),`permissão ${code}`);
 assert.ok((await db.query("SELECT count(*)::int n FROM profile_management")).rows[0].n>0);
 const columns=await db.query("SELECT column_name FROM information_schema.columns WHERE table_schema='asu' AND table_name='user_access'");
 for(const column of ['app_user','status','valid_from','valid_until'])assert.ok(columns.rows.some(row=>row.column_name===column),`coluna ${column}`);
 assert.equal((await db.query("SELECT count(*)::int n FROM access_invitations")).rows[0].n,0);
 const applicationColumns=await db.query("SELECT column_name FROM information_schema.columns WHERE table_schema='asu' AND table_name='enrollment_applications'");
 assert.ok(applicationColumns.rows.some(row=>row.column_name==='student'));
 // Pré-matrícula do aluno existente: uma por ano, liberada após cancelamento.
 await db.exec("INSERT INTO people(id,unit,name,category,birth) VALUES(2,1,'Participante Pré','Aluno','2011-01-01');");
 await db.query("INSERT INTO enrollment_applications(id,unit,year,kind,student,student_name,birth_date,guardian_name,guardian_phone) VALUES(2,1,1,'Rematrícula',2,'Participante Pré','2011-01-01','Responsável','000')");
 await assert.rejects(db.query("INSERT INTO enrollment_applications(id,unit,year,kind,student,student_name,birth_date,guardian_name,guardian_phone) VALUES(3,1,1,'Rematrícula',2,'Participante Pré','2011-01-01','Responsável','000')"));
 await db.query("UPDATE enrollment_applications SET status='Cancelada' WHERE student=2");
 await db.query("INSERT INTO enrollment_applications(id,unit,year,kind,student,student_name,birth_date,guardian_name,guardian_phone) VALUES(3,1,1,'Rematrícula',2,'Participante Pré','2011-01-01','Responsável','000')");
 assert.equal((await db.query('SELECT count(*)::int total FROM enrollment_applications WHERE student=2')).rows[0].total,2);
 // Histórico encerrado continua gravado sem ocupar vaga ativa.
 await db.exec("INSERT INTO enrollments(id,unit,student,class,year,origin,status) VALUES(2,1,2,1,1,'Histórico da unidade','Concluída');");
 assert.equal((await db.query("SELECT count(*)::int total FROM enrollments WHERE student=2 AND status='Concluída'")).rows[0].total,1);
 } finally {await db.close();}
});
