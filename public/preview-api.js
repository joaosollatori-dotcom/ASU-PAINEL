"use strict";

window.createPreviewApi = function createPreviewApi() {
  let sequence = 1000;
  const nextId = () => ++sequence;
  const date = new Date().toISOString().slice(0, 10);
  const due = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const units = [
    {id:1,name:"ASU - Mutuns",address:"Mutuns",logo:""},
    {id:2,name:"ASU - R. de Palha",address:"R. de Palha",logo:""}
  ];
  const data = {
    1: {
      people: [
        {id:101,unit:1,category:"Aluno",name:"Ana Beatriz Souza",email:"ana@exemplo.com",phone:"(68) 99999-0101",birth:"2014-03-18",education:"",contract:""},
        {id:102,unit:1,category:"Aluno",name:"Carlos Eduardo Lima",email:"",phone:"(68) 99999-0102",birth:"2013-09-02",education:"",contract:""},
        {id:103,unit:1,category:"Responsável",name:"Marina Souza",email:"marina@exemplo.com",phone:"(68) 99999-0103",birth:"",education:"",contract:""},
        {id:104,unit:1,category:"Professor",name:"João Mendes",email:"joao@asu.edu.br",phone:"(68) 99999-0104",birth:"",education:"Licenciatura em Matemática",contract:"CLT"}
      ],
      years:[{id:111,unit:1,name:"2026",minGrade:6,minAttendance:75}],
      classes:[{id:121,unit:1,year:111,name:"6º A",course:"Ensino Fundamental",stage:"Anos finais",grade:"6º ano",shift:"Manhã",capacity:30,evaluationMode:"Notas"}],
      subjects:[{id:131,unit:1,schoolClass:121,name:"Matemática",teacher:104,evaluationMode:"Notas"}],
      enrollments:[{id:141,unit:1,student:101,schoolClass:121,year:111,origin:"Matrícula presencial",status:"Ativa",previous:null}],
      applications:[],
      diary:{},
      items:[{id:171,unit:1,name:"Papel A4",code:"MAT-001",measure:"Resma"}],
      movements:[{id:181,unit:1,item:171,delta:12,note:"Estoque inicial",createdAt:new Date().toISOString()}]
    },
    2: {
      people:[
        {id:201,unit:2,category:"Aluno",name:"Luiza Fernandes",email:"luiza@exemplo.com",phone:"(68) 99999-0201",birth:"2015-01-11",education:"",contract:""},
        {id:202,unit:2,category:"Professor",name:"Raquel Alves",email:"raquel@asu.edu.br",phone:"(68) 99999-0202",birth:"",education:"Licenciatura em Letras",contract:"CLT"}
      ],
      years:[{id:211,unit:2,name:"2026",minGrade:6,minAttendance:75}],
      classes:[{id:221,unit:2,year:211,name:"5º A",course:"Ensino Fundamental",stage:"Anos iniciais",grade:"5º ano",shift:"Tarde",capacity:25,evaluationMode:"Notas"}],
      subjects:[{id:231,unit:2,schoolClass:221,name:"Língua Portuguesa",teacher:202,evaluationMode:"Notas"}],
      enrollments:[{id:241,unit:2,student:201,schoolClass:221,year:211,origin:"Matrícula online",status:"Ativa",previous:null}],
      applications:[],diary:{},items:[],movements:[]
    }
  };

  const clone = value => structuredClone(value);
  const bodyOf = options => options.body ? JSON.parse(options.body) : {};
  const unitData = id => data[id] || (data[id] = {people:[],years:[],classes:[],subjects:[],enrollments:[],applications:[],diary:{},items:[],movements:[]});
  data[1].calendars = [
    {id:1810,unit:1,yearId:111,name:"Calendário anual",startsOn:"2026-02-01",endsOn:"2026-12-15",events:[
      {date:"2026-02-01",title:"Início do ano letivo",type:"AULA"},
      {date:"2026-12-15",title:"Encerramento do ano letivo",type:"EVENTO"}
    ]}
  ];
  data[1].events = [
    {id:1820,unit:1,title:"Apresentação cultural",startsAt:`${due}T14:00:00`,location:"ASU - Mutuns",status:"PLANEJADO",checklist:""}
  ];
  const byId = (items,id) => items.find(item => item.id === Number(id));
  const classesView = id => {
    const d=unitData(id);
    return d.classes.map(item=>{
      const occupied=d.enrollments.filter(e=>e.schoolClass===item.id&&e.status==="Ativa").length;
      return {...item,yearName:byId(d.years,item.year)?.name||"",occupied,available:Math.max(0,item.capacity-occupied)};
    });
  };
  const subjectsView = (id,classId) => {
    const d=unitData(id);
    return d.subjects.filter(item=>!classId||item.schoolClass===Number(classId)).map(item=>({...item,evaluationMode:item.evaluationMode||"Notas",className:byId(d.classes,item.schoolClass)?.name||"",teacherName:byId(d.people,item.teacher)?.name||""}));
  };
  const enrollmentsView = id => {
    const d=unitData(id);
    return d.enrollments.map(item=>({...item,studentName:byId(d.people,item.student)?.name||"",className:byId(d.classes,item.schoolClass)?.name||"",yearName:byId(d.years,item.year)?.name||"",enrolledOn:item.enrolledOn||""}));
  };
  const applicationsView = id => {
    const d=unitData(id);
    return d.applications.map(item=>({...item,yearName:byId(d.years,item.year)?.name||"",desiredClassName:byId(d.classes,item.desiredClass)?.name||""}));
  };

  async function request(path, options={}) {
    const url=new URL(path,"https://preview.asu.local");
    const method=(options.method||"GET").toUpperCase();
    const parts=url.pathname.split("/").filter(Boolean);
    const payload=bodyOf(options);

    const demoProfiles=[
      {id:0,code:"NETWORK_ADMIN",name:"Administrador do sistema",scope:"REDE",rank:100,description:"Acesso total de demonstração"},
      {id:1,code:"UNIT_DIRECTOR",name:"Diretor",scope:"UNIDADE",rank:80,description:"Gestão da unidade"},
      {id:2,code:"SECRETARY",name:"Secretário",scope:"UNIDADE",rank:50,description:"Cadastros e matrículas"},
      {id:3,code:"TEACHER",name:"Professor",scope:"TURMA",rank:30,description:"Diários e disciplinas atribuídas"},
      {id:4,code:"STUDENT",name:"Aluno",scope:"PROPRIO",rank:10,description:"Portal do aluno"}
    ];
    const demoAuth={userId:"00000000-0000-0000-0000-000000000001",name:"Administrador de demonstração",email:"demo@asu.local",units:clone(units.map(unit=>({id:unit.id,name:unit.name}))),selectedUnit:1,permissions:["*"],profiles:[demoProfiles[0]]};
    if(url.pathname==="/api/v1/auth/me") return clone(demoAuth);
    if(url.pathname==="/api/v1/auth/login") return clone({challengeId:"preview-challenge",email:payload.email||"demo@asu.local",message:"Código de demonstração: 123456"});
    if(url.pathname==="/api/v1/auth/verify") return clone({...demoAuth,selectedUnit:null});
    if(url.pathname==="/api/v1/auth/resend") return clone({message:"Novo código enviado."});
    if(url.pathname==="/api/v1/auth/select-unit") return clone({...demoAuth,selectedUnit:Number(payload.unit)||1});
    if(url.pathname==="/api/v1/auth/logout") return clone({message:"Sessão encerrada."});
    if(url.pathname==="/api/v1/auth/access-request") return clone({message:"Solicitação enviada."});
    if(url.pathname==="/api/v1/access/users") return clone([]);
    if(url.pathname==="/api/v1/access/profiles") return clone(demoProfiles);
    if(url.pathname==="/api/v1/access/invitations") return clone([]);
    if(url.pathname==="/api/v1/access/requests") return clone([]);
    if(url.pathname==="/api/v1/access/audit") return clone([]);
    if(url.pathname.startsWith("/api/v1/access/profiles/")&&url.pathname.endsWith("/permissions")) return clone(["profile.read","people.read"]);

    if(url.pathname==="/api/v1/dashboard") {
      const rows=units.map(unit=>{const d=unitData(unit.id);return{id:unit.id,name:unit.name,students:d.people.filter(p=>p.category==="Aluno").length,classes:d.classes.length,active_enrollments:d.enrollments.filter(e=>e.status==="Ativa").length,subjects_without_teacher:d.subjects.filter(s=>!s.teacher).length};});
      return clone({totals:{students:rows.reduce((s,r)=>s+r.students,0),classes:rows.reduce((s,r)=>s+r.classes,0),activeEnrollments:rows.reduce((s,r)=>s+r.active_enrollments,0),subjectsWithoutTeacher:rows.reduce((s,r)=>s+r.subjects_without_teacher,0)},units:rows});
    }
    if(url.pathname==="/api/v1/units") {
      if(method==="POST"){const unit={id:nextId(),address:"",logo:"",...payload};units.push(unit);unitData(unit.id);return clone(unit);}
      return clone(units);
    }

    const unit=Number(parts[3]);
    const d=unitData(unit);
    const area=parts[4];
    if (area === "notification-views") {
      d.viewedNotifications ||= [];
      if (method === "POST") d.viewedNotifications = [...new Set([...d.viewedNotifications, ...(payload.keys || [])])];
      return clone({keys:d.viewedNotifications});
    }
    if (area === "intelligence" && parts[5] === "insights") {
      const reports = [
        {key:"photos",title:"Fotos pendentes",description:"Sem foto na ficha",severity:"warning",count:d.people.filter(person => person.category === "Aluno" && !person.photo).length},
        {key:"documents",title:"Documentos pendentes",description:"Documentação incompleta",severity:"warning",count:d.enrollments.filter(item => item.status === "Ativa" && item.documentStatus !== "Completo").length},
        {key:"teachers",title:"Sem educador",description:"Atividades sem vínculo",severity:"warning",count:d.subjects.filter(item => !item.teacher).length},
        {key:"events",title:"Próximos eventos",description:"Eventos planejados",severity:"info",count:(d.events || []).length}
      ];
      const key = parts[6];
      if (!key) return clone(reports.filter(report => report.count > 0));
      const report = reports.find(item => item.key === key);
      if (!report) throw new Error("Relatório não encontrado.");
      const rows = {
        photos:d.people.filter(person => person.category === "Aluno" && !person.photo).map(person => [person.name]),
        documents:d.enrollments.filter(item => item.status === "Ativa" && item.documentStatus !== "Completo").map(item => [byId(d.people,item.student)?.name || "—"]),
        teachers:d.subjects.filter(item => !item.teacher).map(item => [item.name]),
        events:(d.events || []).map(item => [item.title])
      };
      return clone({...report,headers:[key === "events" ? "Evento" : key === "teachers" ? "Matéria" : "Participante"],rows:rows[key]});
    }
    if (method === "GET" && area === "events") return clone(d.events || []);
    if (method === "GET" && area === "gallery") return clone(d.gallery || []);
    if(area==="people") {
      if(method==="POST"){const person={id:nextId(),unit,...payload};d.people.push(person);return clone(person);}
      const category=url.searchParams.get("category"); return clone(d.people.filter(person=>!category||person.category===category));
    }
    if(area==="academic") {
      const resource=parts[5];const id=Number(parts[6]);
      if (method === "GET" && resource === "calendars") return clone(d.calendars || []);
      if (method === "GET" && resource === "schedules") return clone(d.schedules || []);
      if(method==="DELETE"&&resource==="classes"){
        if(d.enrollments.some(item=>item.schoolClass===id))throw new Error("Não é possível excluir uma turma com matrículas.");
        d.subjects=d.subjects.filter(item=>item.schoolClass!==id);d.classes=d.classes.filter(item=>item.id!==id);return clone({});
      }
      if(method==="DELETE"&&resource==="years"){
        if(d.classes.some(item=>item.year===id))throw new Error("Não é possível excluir um ano letivo com turmas.");
        d.years=d.years.filter(item=>item.id!==id);return clone({});
      }
      if(resource==="years") {if(method==="POST"){const item={id:nextId(),unit,...payload};d.years.push(item);return clone(item);}return clone(d.years);}
      if(resource==="classes") {if(method==="POST"){const item={id:nextId(),unit,evaluationMode:payload.evaluationMode||"Notas",...payload};d.classes.push(item);return clone(classesView(unit).find(value=>value.id===item.id));}return clone(classesView(unit));}
      if(resource==="subjects") {if(method==="POST"){const item={id:nextId(),unit,evaluationMode:payload.evaluationMode||"Notas",...payload};d.subjects.push(item);return clone(subjectsView(unit).find(value=>value.id===item.id));}return clone(subjectsView(unit,url.searchParams.get("classId")));}
    }
    if(method==="GET" && ["documents","document-expectations","required-documents"].includes(area))return clone([]);
    if(area==="students") {
      const studentId=Number(parts[5]);const resource=parts[6];const person=byId(d.people,studentId);
      if(method==="POST"&&resource==="pre-enrollment") {
        if(!person)throw new Error("Participante não encontrado.");
        const currentYear=Math.max(...d.years.map(item=>Number(item.name)||0),new Date().getFullYear());
        const targetName=String(currentYear+1);
        let target=d.years.find(item=>item.name===targetName);
        if(!target){const template=d.years[0]||{};target={id:nextId(),unit,name:targetName,minGrade:template.minGrade||6,minAttendance:template.minAttendance||75};d.years.push(target);}
        if(d.applications.some(item=>item.student===studentId&&item.year===target.id&&!["Cancelada","Indeferida"].includes(item.status)))throw new Error(`Este participante já possui pré-matrícula para ${targetName}.`);
        const application={id:nextId(),token:"preview",unit,year:target.id,desiredClass:null,kind:"Rematrícula",studentName:person.name,birthDate:person.birth||"",cpf:"",currentSchool:"",guardianName:"Não informado",guardianRelationship:"Responsável",guardianPhone:"",guardianEmail:"",origin:"Pré-matrícula na ficha do aluno",status:"Recebida",formData:"{}",reviewNotes:"",submittedAt:new Date().toISOString(),reviewedAt:null,createdStudent:null,createdEnrollment:null,student:studentId};
        d.applications.push(application);return clone(applicationsView(unit).find(item=>item.id===application.id));
      }
      if(!studentId)return clone(d.people.filter(item=>item.category==="Aluno").map(item=>({...item,age:item.birth?Math.floor((Date.now()-new Date(item.birth).getTime())/31557600000):null,cpf:"",rgNumber:"",currentSchool:"",motherName:"",fatherName:""})));
      if(resource==="documents"||resource==="document-expectations")return clone([]);
      if(!person)throw new Error("Participante não encontrado.");
      return clone({student:person,guardians:[]});
    }
    if(area==="enrollment-applications") {
      if(method==="POST"){
        const student=payload.student||{};
        const guardian=student.mother?.name?student.mother:student.father?.name?student.father:null;
        const item={id:nextId(),token:"preview",unit,year:payload.year,desiredClass:payload.desiredClass||null,kind:payload.kind,studentName:student.name||"",birthDate:student.birth||"",cpf:student.cpf||"",currentSchool:student.currentSchool||"",guardianName:guardian?.name||"Não informado",guardianRelationship:student.mother?.name?"Mãe":student.father?.name?"Pai":"Responsável",guardianPhone:guardian?.phone||"",guardianEmail:guardian?.email||"",origin:payload.origin||"Portal de pré-matrícula",status:"Recebida",formData:JSON.stringify(student),reviewNotes:"",submittedAt:new Date().toISOString(),reviewedAt:null,createdStudent:null,createdEnrollment:null,student:null};
        d.applications.push(item);return clone(applicationsView(unit).find(value=>value.id===item.id));
      }
      return clone(applicationsView(unit));
    }
    if(area==="enrollments") {
      if(parts[5]==="close-year"&&method==="POST"){
        let closed=0;for(const item of d.enrollments){if(item.year===Number(payload.year)&&item.status==="Ativa"){item.status="Concluída";closed++;}}
        return clone({closed});
      }
      if(parts[5]==="history"&&method==="POST"){
        let created=0,skipped=0;for(const student of payload.students||[]){if(d.enrollments.some(item=>item.student===student&&item.year===Number(payload.year))){skipped++;continue;}d.enrollments.push({id:nextId(),unit,student,schoolClass:payload.schoolClass,year:Number(payload.year),origin:"Histórico da unidade",status:"Concluída",previous:null,enrolledOn:date});created++;}
        return clone({created,skipped});
      }
      if(method==="POST"){const klass=byId(d.classes,payload.schoolClass);const item={id:nextId(),unit,student:payload.student,schoolClass:payload.schoolClass,year:klass?.year,origin:payload.origin,status:"Ativa",previous:null,enrolledOn:date};d.enrollments.push(item);return clone(enrollmentsView(unit).find(value=>value.id===item.id));}
      return clone(enrollmentsView(unit));
    }
    if(area==="classes") {
      const classId=Number(parts[5]); const operation=parts[6];
      if(operation==="diary") {
        const subject=Number(url.searchParams.get("subject")||payload.subject);
        const lessonDate=String(url.searchParams.get("date")||payload.date||date);
        const key=`${classId}:${subject}:${lessonDate}`;
        const roster=()=>d.enrollments.filter(item=>item.schoolClass===classId&&item.status==="Ativa").map(enrollment=>{const entry=(d.diary[key]?.students||[]).find(item=>item.enrollment===enrollment.id)||{};return{enrollment:enrollment.id,studentName:byId(d.people,enrollment.student)?.name,grade:entry.grade??null,attendance:entry.attendance??null,notes:entry.notes||""};});
        if(method==="PUT")d.diary[key]={date:lessonDate,subject,subjectName:byId(d.subjects,subject)?.name||"",hadClass:Boolean(payload.hadClass),students:payload.hadClass?(payload.entries||[]):[]};
        return clone({date:lessonDate,subject,subjectName:byId(d.subjects,subject)?.name||"",hadClass:Boolean(d.diary[key]?.hadClass),students:roster()});
      }
      if(operation==="results") return clone(d.enrollments.filter(e=>e.schoolClass===classId&&e.status==="Ativa").flatMap(e=>d.subjects.filter(s=>s.schoolClass===classId).map(s=>{const entries=Object.values(d.diary).filter(day=>day.subject===s.id).flatMap(day=>day.students||[]).filter(item=>item.enrollment===e.id&&item.grade!=null);const mean=entries.length?entries.reduce((sum,item)=>sum+Number(item.grade),0)/entries.length:null;const attendance=entries.length?Math.round(10000*entries.filter(item=>item.attendance==="P").length/entries.length)/100:null;return{student_name:byId(d.people,e.student)?.name,subject_name:s.name,mean:mean===null?null:Math.round(mean*100)/100,attendance,status:mean===null?"Sem lançamento":mean>=6&&(attendance??100)>=75?"Aprovado":"Em recuperação"};})));
    }
    if(area==="stock") {
      const resource=parts[5];
      const id=Number(parts[6]);
      if(resource==="items"){
        if(method==="POST"){const item={id:nextId(),unit,code:payload.code||`MAT-${String(nextId()).slice(-4)}`,audience:payload.audience||"Para alunos",variations:payload.variations||[],...payload};item.code=payload.code||item.code;d.items.push(item);return clone(item);}
        if(method==="PUT"){const item=byId(d.items,id);if(!item)throw new Error("Material não encontrado.");Object.assign(item,payload);return clone(item);}
        if(method==="DELETE"){d.items=d.items.filter(item=>item.id!==id);return clone({});}
        return clone(d.items.map(item=>({...item,balance:d.movements.filter(move=>move.item===item.id).reduce((sum,move)=>sum+move.delta,0)})));
      }
      if(resource==="movements"){
        const view=()=>d.movements.map(move=>({...move,itemName:byId(d.items,move.item)?.name||""})).sort((a,b)=>b.id-a.id);
        if(method==="POST"){const delta=payload.direction==="Saída"?-payload.quantity:payload.quantity;const move={id:nextId(),unit,item:payload.item,delta,note:payload.note||"",purpose:payload.purpose||"Movimento",recipientType:payload.recipientType||"",person:payload.person??null,recipientReference:payload.recipientReference||"",createdAt:new Date().toISOString()};d.movements.push(move);return clone(view().find(entry=>entry.id===move.id));}
        if(method==="PUT"){const move=byId(d.movements,id);if(!move)throw new Error("Movimentação não encontrada.");Object.assign(move,{item:Number(payload.item),delta:payload.direction==="Saída"?-payload.quantity:payload.quantity,note:payload.note||"",purpose:payload.purpose||"Movimento",recipientType:payload.recipientType||"",person:payload.person??null,recipientReference:payload.recipientReference||""});return clone(view().find(entry=>entry.id===move.id));}
        if(method==="DELETE"){d.movements=d.movements.filter(move=>move.id!==id);return clone({});}
        return clone(view());
      }
    }
    if(area==="uniforms") {
      const id=Number(parts[6]);
      const normalize=value=>String(value||"").trim().toLocaleLowerCase("pt-BR");
      if(method==="POST"){const entry={id:nextId(),unit,status:"Solicitado",requestedOn:date,deliveredOn:null,returnedOn:null,studentName:String(payload.studentName||payload.student||""),size:payload.size||"",quantity:Number(payload.quantity)||1,item:payload.item||"",...payload};d.uniformRequests=d.uniformRequests||[];d.uniformRequests.push(entry);return clone(entry);}
      if(method==="PUT"){const list=d.uniformRequests||[];const entry=byId(list,id);if(!entry)throw new Error("Solicitação não encontrada.");Object.assign(entry,payload);return clone(entry);}
      if(method==="DELETE"){d.uniformRequests=(d.uniformRequests||[]).filter(entry=>entry.id!==id);return clone({});}
      return clone((d.uniformRequests||[]).map(entry=>({...entry,stockItem:(d.items.find(item=>normalize(item.name)===normalize(entry.item))||{}).id??null})));
    }
    throw new Error("Recurso indisponível no modo de visualização.");
  }
  return {request};
};
