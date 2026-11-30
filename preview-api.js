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
      years:[{id:111,unit:1,name:"2026",periods:4,minGrade:6,minAttendance:75}],
      classes:[{id:121,unit:1,year:111,name:"6º A",course:"Ensino Fundamental",stage:"Anos finais",grade:"6º ano",shift:"Manhã",capacity:30}],
      subjects:[{id:131,unit:1,schoolClass:121,name:"Matemática",teacher:104}],
      enrollments:[{id:141,unit:1,student:101,schoolClass:121,year:111,origin:"Matrícula presencial",status:"Ativa",previous:null}],
      marks:[{enrollment:141,subject:131,period:1,grade:8.5,lessons:20,absences:1}],
      books:[{id:151,unit:1,name:"O Pequeno Príncipe",author:"Antoine de Saint-Exupéry",publisher:"Agir",media:"Livro",language:"Português",collection:"Literatura",subject:"Ficção",digitalUrl:"",videoUrl:""}],
      copies:[{id:161,unit:1,book:151,name:"ASU-M-0001"}], loans:[],
      items:[{id:171,unit:1,name:"Papel A4",code:"MAT-001",measure:"Resma"}],
      movements:[{id:181,unit:1,item:171,delta:12,note:"Estoque inicial",createdAt:new Date().toISOString()}]
    },
    2: {
      people:[
        {id:201,unit:2,category:"Aluno",name:"Luiza Fernandes",email:"luiza@exemplo.com",phone:"(68) 99999-0201",birth:"2015-01-11",education:"",contract:""},
        {id:202,unit:2,category:"Professor",name:"Raquel Alves",email:"raquel@asu.edu.br",phone:"(68) 99999-0202",birth:"",education:"Licenciatura em Letras",contract:"CLT"}
      ],
      years:[{id:211,unit:2,name:"2026",periods:4,minGrade:6,minAttendance:75}],
      classes:[{id:221,unit:2,year:211,name:"5º A",course:"Ensino Fundamental",stage:"Anos iniciais",grade:"5º ano",shift:"Tarde",capacity:25}],
      subjects:[{id:231,unit:2,schoolClass:221,name:"Língua Portuguesa",teacher:202}],
      enrollments:[{id:241,unit:2,student:201,schoolClass:221,year:211,origin:"Matrícula online",status:"Ativa",previous:null}],
      marks:[],books:[],copies:[],loans:[],items:[],movements:[]
    }
  };

  const clone = value => structuredClone(value);
  const bodyOf = options => options.body ? JSON.parse(options.body) : {};
  const unitData = id => data[id] || (data[id] = {people:[],years:[],classes:[],subjects:[],enrollments:[],marks:[],books:[],copies:[],loans:[],items:[],movements:[]});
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
    return d.subjects.filter(item=>!classId||item.schoolClass===Number(classId)).map(item=>({...item,className:byId(d.classes,item.schoolClass)?.name||"",teacherName:byId(d.people,item.teacher)?.name||""}));
  };
  const enrollmentsView = id => {
    const d=unitData(id);
    return d.enrollments.map(item=>({...item,studentName:byId(d.people,item.student)?.name||"",className:byId(d.classes,item.schoolClass)?.name||"",yearName:byId(d.years,item.year)?.name||""}));
  };

  async function request(path, options={}) {
    const url=new URL(path,"https://preview.asu.local");
    const method=(options.method||"GET").toUpperCase();
    const parts=url.pathname.split("/").filter(Boolean);
    const payload=bodyOf(options);

    const demoProfiles=[
      {id:0,code:"NETWORK_ADMIN",name:"Administrador da rede",scope:"REDE",rank:100,description:"Acesso total de demonstração"},
      {id:1,code:"UNIT_DIRECTOR",name:"Direção da unidade",scope:"UNIDADE",rank:80,description:"Gestão da unidade"},
      {id:2,code:"SECRETARY",name:"Secretaria escolar",scope:"UNIDADE",rank:50,description:"Cadastros e matrículas"}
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
    if(area==="people") {
      if(method==="POST"){const person={id:nextId(),unit,...payload};d.people.push(person);return clone(person);}
      const category=url.searchParams.get("category"); return clone(d.people.filter(person=>!category||person.category===category));
    }
    if(area==="academic") {
      const resource=parts[5];
      if(resource==="years") {if(method==="POST"){const item={id:nextId(),unit,...payload};d.years.push(item);return clone(item);}return clone(d.years);}
      if(resource==="classes") {if(method==="POST"){const item={id:nextId(),unit,...payload};d.classes.push(item);return clone(classesView(unit).find(value=>value.id===item.id));}return clone(classesView(unit));}
      if(resource==="subjects") {if(method==="POST"){const item={id:nextId(),unit,...payload};d.subjects.push(item);return clone(subjectsView(unit).find(value=>value.id===item.id));}return clone(subjectsView(unit,url.searchParams.get("classId")));}
    }
    if(area==="enrollments") {
      if(method==="POST"){const klass=byId(d.classes,payload.schoolClass);const item={id:nextId(),unit,student:payload.student,schoolClass:payload.schoolClass,year:klass?.year,origin:payload.origin,status:"Ativa",previous:null};d.enrollments.push(item);return clone(enrollmentsView(unit).find(value=>value.id===item.id));}
      return clone(enrollmentsView(unit));
    }
    if(area==="classes") {
      const classId=Number(parts[5]); const operation=parts[6];
      if(operation==="diary") {
        if(method==="PUT"){for(const mark of payload.marks){const current=d.marks.find(item=>item.enrollment===mark.enrollment&&item.subject===payload.subject&&item.period===payload.period);if(current)Object.assign(current,mark);else d.marks.push({...mark,subject:payload.subject,period:payload.period});}}
        const subject=Number(url.searchParams.get("subject")||payload.subject);const period=Number(url.searchParams.get("period")||payload.period);return clone(d.enrollments.filter(item=>item.schoolClass===classId&&item.status==="Ativa").map(enrollment=>{const mark=d.marks.find(item=>item.enrollment===enrollment.id&&item.subject===subject&&item.period===period)||{};return{enrollment:enrollment.id,studentName:byId(d.people,enrollment.student)?.name,subject,subjectName:byId(d.subjects,subject)?.name,period,grade:mark.grade??null,lessons:mark.lessons??null,absences:mark.absences??null,closed:false};}));
      }
      if(operation==="results") return clone(d.enrollments.filter(e=>e.schoolClass===classId&&e.status==="Ativa").flatMap(e=>d.subjects.filter(s=>s.schoolClass===classId).map(s=>{const marks=d.marks.filter(m=>m.enrollment===e.id&&m.subject===s.id);const mean=marks.length?marks.reduce((sum,m)=>sum+m.grade,0)/marks.length:null;const lessons=marks.reduce((sum,m)=>sum+m.lessons,0);const absences=marks.reduce((sum,m)=>sum+m.absences,0);const attendance=lessons?Math.round(10000*(lessons-absences)/lessons)/100:null;return{student_name:byId(d.people,e.student)?.name,subject_name:s.name,mean:mean===null?null:Math.round(mean*100)/100,attendance,status:mean===null?"Sem lançamento":mean>=6&&(attendance??100)>=75?"Aprovado":"Em recuperação"};})));
    }
    if(area==="library") {
      const resource=parts[5];
      if(resource==="books"){if(method==="POST"){const item={id:nextId(),unit,...payload};d.books.push(item);return clone(item);}return clone(d.books);}
      if(resource==="copies"){if(method==="POST"){const item={id:nextId(),unit,...payload};d.copies.push(item);}return clone(d.copies.map(copy=>({...copy,bookName:byId(d.books,copy.book)?.name||"",available:!d.loans.some(loan=>loan.copy===copy.id&&!loan.returnedAt)})));}
      if(resource==="loans") {
        const loanId=Number(parts[6]);
        if(parts[7]==="return"&&method==="POST"){byId(d.loans,loanId).returnedAt=new Date().toISOString();}
        else if(method==="POST")d.loans.push({id:nextId(),unit,...payload,loanedAt:new Date().toISOString(),returnedAt:null});
        return clone(d.loans.map(loan=>({...loan,copyName:byId(d.copies,loan.copy)?.name||"",bookName:byId(d.books,byId(d.copies,loan.copy)?.book)?.name||"",studentName:byId(d.people,loan.student)?.name||"",overdue:!loan.returnedAt&&loan.dueOn<date})).sort((a,b)=>b.id-a.id));
      }
    }
    if(area==="stock") {
      const resource=parts[5];
      if(resource==="items"){if(method==="POST"){const item={id:nextId(),unit,...payload};d.items.push(item);}return clone(d.items.map(item=>({...item,balance:d.movements.filter(move=>move.item===item.id).reduce((sum,move)=>sum+move.delta,0)})));}
      if(resource==="movements"){if(method==="POST"){const delta=payload.direction==="Saída"?-payload.quantity:payload.quantity;d.movements.push({id:nextId(),unit,item:payload.item,delta,note:payload.note||"",createdAt:new Date().toISOString()});}return clone(d.movements.map(move=>({...move,itemName:byId(d.items,move.item)?.name||""})).sort((a,b)=>b.id-a.id));}
    }
    throw new Error("Recurso indisponível no modo de visualização.");
  }
  return {request};
};
