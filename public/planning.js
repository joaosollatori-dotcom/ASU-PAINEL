(function () {
  const $one = selector => document.querySelector(selector);
  function buildLessonPayload(form) {
    const raw = Object.fromEntries(new FormData(form));
    const files = [...(form.querySelector('[name="attachments"]')?.files || [])];
    const details = {};
    Object.keys(raw).filter(key => key.startsWith("details_")).forEach(key => {
      details[key.slice(8)] = String(raw[key] || "").trim();
      delete raw[key];
    });
    delete raw.attachments;
    delete raw.classGroup;
    raw.classId = raw.classId ? Number(raw.classId) : null;
    raw.subjectId = raw.subjectId ? Number(raw.subjectId) : null;
    raw.teacherId = raw.teacherId ? Number(raw.teacherId) : null;
    raw.periodId = raw.periodId ? Number(raw.periodId) : null;
    raw.parentId = raw.parentId ? Number(raw.parentId) : null;
    raw.bnccSkills = String(raw.bnccSkills || "").split(",").map(item => item.trim()).filter(Boolean);
    raw.details = details;
    return { payload: raw, files };
  }
  function pickerClasses(form) {
    return form.id === "lesson-record-form" ? (window.lessonRecordClasses || []) : (form.id === "schedule-form" || form.id === "generate-form" ? (window.academicClasses || []) : (window.planningClasses || []));
  }
  function pickerSubjects(form) {
    return form.id === "lesson-record-form" ? (window.lessonRecordSubjects || []) : (form.id === "schedule-form" ? (window.academicSubjects || []) : (window.planningSubjects || []));
  }
  function syncSubjects(form) {
    const classId = form.querySelector("[data-class-id]")?.value;
    const select = form.querySelector("[data-subject-select]");
    if (select) select.innerHTML = subjectOptionsFor(pickerSubjects(form), classId, select.value);
  }
  function syncClassOptions(form) {
    const group = form.querySelector("[data-class-group]")?.value || "";
    const classSelect = form.querySelector("[data-class-id]");
    if (classSelect) classSelect.innerHTML = classOptionsFor(pickerClasses(form), group, classSelect.value);
    syncSubjects(form);
  }
  function bindPickers() {
    document.querySelectorAll("[data-class-group]").forEach(select => { select.onchange = () => syncClassOptions(select.closest("form")); });
    document.querySelectorAll("[data-class-id]").forEach(select => { select.onchange = () => syncSubjects(select.closest("form")); });
  }
  function bindPlanning() {
    const form = $("#lesson-plan-form");
    if (!form) return;
    const state = form.querySelector("[data-autosave-state]");
    const setState = text => { if (state) state.textContent = text; };
    let timer = null;
    const autosave = async () => {
      const id = form.dataset.plan;
      if (!id) return;
      try {
        const { payload } = buildLessonPayload(form);
        await request(`/api/v1/units/${currentUnit}/lesson-plans/${id}/autosave`, { method: "PATCH", body: JSON.stringify(payload) });
        setState("Salvo automaticamente");
      } catch (error) { setState(error.message || "Erro ao salvar"); }
    };
    form.addEventListener("input", () => {
      setState("Alterações não salvas");
      if (!form.dataset.plan) return;
      clearTimeout(timer);
      timer = setTimeout(autosave, 1800);
    });
    form.onsubmit = async event => {
      event.preventDefault();
      clearTimeout(timer);
      try {
        const { payload, files } = buildLessonPayload(form);
        const id = form.dataset.plan;
        const plan = await request(`/api/v1/units/${currentUnit}/lesson-plans${id ? `/${id}` : ""}`, { method: id ? "PUT" : "POST", body: JSON.stringify(payload) });
        for (const file of files) {
          if (file.size > 10 * 1024 * 1024) throw new Error("O limite é 10 MB por arquivo.");
          const multipart = new FormData();
          multipart.append("file", file);
          await request(`/api/v1/units/${currentUnit}/lesson-plans/${plan.id}/attachments`, { method: "POST", body: multipart });
        }
        saved(form);
        toast(files.length ? `Planejamento salvo com ${files.length} arquivo(s).` : "Planejamento salvo.");
        pendingFormView = null;
        lastFormView = null;
        location.hash = `aulas?tab=planejamento&plan=${plan.id}`;
        await render();
      } catch (error) { reportError(error); }
    };
    document.querySelectorAll("[data-close-planning]").forEach(button => { button.onclick = () => { form.closest("dialog")?.close(); location.hash = "aulas?tab=planejamento"; }; });
    const dialog = $("#lesson-plan-dialog");
    if (dialog && (params().get("plan") || params().get("new") === "1") && !dialog.open) dialog.showModal();
    document.querySelectorAll("[data-open-planning]").forEach(button => { button.onclick = () => { location.hash = "aulas?tab=planejamento&new=1"; }; });
    document.querySelectorAll("[data-preview-plan]").forEach(button => { button.onclick = () => window.print(); });
    document.querySelectorAll("[data-export-plan]").forEach(button => {
      button.onclick = () => {
        const { payload } = buildLessonPayload(form);
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `${payload.title || "planejamento"}.json`;
        link.click();
        URL.revokeObjectURL(link.href);
      };
    });
  }
  function bindPlanActions() {
    const action = async (id, name, body = {}) => {
      try { await request(`/api/v1/units/${currentUnit}/lesson-plans/${id}/${name}`, { method: "POST", body: JSON.stringify(body) }); toast("Planejamento atualizado."); await render(); }
      catch (error) { reportError(error); }
    };
    document.querySelectorAll("[data-submit-plan]").forEach(button => { button.onclick = () => action(button.dataset.submitPlan, "submit"); });
    document.querySelectorAll("[data-start-review]").forEach(button => { button.onclick = () => action(button.dataset.startReview, "start-review"); });
    document.querySelectorAll("[data-approve-plan]").forEach(button => { button.onclick = () => { const comment = prompt("Comentário da aprovação:") || ""; action(button.dataset.approvePlan, "approve", { comment }); }; });
    document.querySelectorAll("[data-return-plan]").forEach(button => { button.onclick = () => { const comment = prompt("Motivo da devolução:"); if (comment) action(button.dataset.returnPlan, "return", { comment }); }; });
    document.querySelectorAll("[data-comment-plan]").forEach(button => { button.onclick = () => { const comment = prompt("Comentário:"); if (comment) action(button.dataset.commentPlan, "comment", { comment }); }; });
    document.querySelectorAll("[data-archive-plan]").forEach(button => { button.onclick = () => { if (confirm("Arquivar este planejamento?")) action(button.dataset.archivePlan, "archive"); }; });
    document.querySelectorAll("[data-copy-plan]").forEach(button => { button.onclick = () => { const title = prompt("Título da cópia:", "Cópia do planejamento"); if (title) action(button.dataset.copyPlan, "copy", { title }); }; });
    document.querySelectorAll("[data-duplicate-plan]").forEach(button => { button.onclick = () => { const title = prompt("Título do planejamento duplicado:", "Planejamento duplicado"); if (title) action(button.dataset.duplicatePlan, "copy", { title }); }; });
    document.querySelectorAll("[data-reuse-plan]").forEach(button => { button.onclick = () => { const title = prompt("Título do novo planejamento:", "Planejamento reutilizado"); if (title) action(button.dataset.reusePlan, "copy", { title }); }; });
    document.querySelectorAll("[data-delete-plan]").forEach(button => { button.onclick = async () => { if (!confirm("Excluir este planejamento?")) return; try { await request(`/api/v1/units/${currentUnit}/lesson-plans/${button.dataset.deletePlan}`, { method: "DELETE" }); toast("Planejamento excluído."); await render(); } catch (error) { reportError(error); } }; });
    document.querySelectorAll("[data-delete-plan-attachment]").forEach(button => { button.onclick = async () => { if (!confirm(`Excluir o arquivo "${button.dataset.name}"?`)) return; try { await request(`/api/v1/units/${currentUnit}/lesson-plans/${button.dataset.plan}/attachments/${button.dataset.deletePlanAttachment}`, { method: "DELETE" }); toast("Arquivo removido."); await render(); } catch (error) { reportError(error); } }; });
  }
  function bindCalendar() {
    const form = $("#calendar-form");
    if (!form) return;
    const dialog = $("#calendar-dialog");
    const rows = form.querySelector("[data-event-rows]");
    const open = calendar => {
      form.reset();
      form.dataset.calendar = calendar?.id || "";
      dialog.querySelector("h2").textContent = calendar ? "Editar calendário" : "Novo calendário";
      form.elements.year.value = calendar?.year || form.elements.year.options[0]?.value || "";
      form.elements.name.value = calendar?.name || "";
      form.elements.startsOn.value = calendar?.startsOn || "";
      form.elements.endsOn.value = calendar?.endsOn || "";
      rows.innerHTML = (calendar?.events?.length ? calendar.events : [{}]).map((event, index) => calendarEventRow(event, window.academicClasses || [], index)).join("");
      dialog.showModal();
    };
    document.querySelectorAll("[data-open-calendar]").forEach(button => { button.onclick = () => open(null); });
    document.querySelectorAll("[data-edit-calendar]").forEach(button => { button.onclick = () => open((window.academicCalendars || []).find(item => Number(item.id) === Number(button.dataset.editCalendar))); });
    document.querySelectorAll("[data-close-calendar]").forEach(button => { button.onclick = () => dialog.close(); });
    document.querySelectorAll("[data-add-event]").forEach(button => {
      button.onclick = () => {
        const index = Math.max(0, ...[...rows.querySelectorAll("[data-event-row]")].map(row => Number(row.dataset.eventIndex) || 0)) + 1;
        rows.insertAdjacentHTML("beforeend", calendarEventRow({}, window.academicClasses || [], index));
      };
    });
    rows.addEventListener("click", event => {
      const button = event.target.closest("[data-remove-event]");
      if (!button) return;
      button.closest("[data-event-row]")?.remove();
      if (!rows.querySelector("[data-event-row]")) rows.innerHTML = calendarEventRow({}, window.academicClasses || [], 0);
    });
    form.onsubmit = async event => {
      event.preventDefault();
      try {
        const raw = Object.fromEntries(new FormData(form));
        const events = [...form.querySelectorAll("[data-event-row]")].map(row => {
          const index = row.dataset.eventIndex;
          const classesSelect = row.querySelector(`[name="event_classes_${index}"]`);
          return {
            date: raw[`event_date_${index}`], endDate: raw[`event_endDate_${index}`], time: raw[`event_time_${index}`],
            title: raw[`event_title_${index}`], type: raw[`event_type_${index}`],
            classIds: [...(classesSelect?.selectedOptions || [])].map(option => Number(option.value)),
            description: raw[`event_description_${index}`]
          };
        });
        const payload = { year: Number(raw.year), name: raw.name, startsOn: raw.startsOn, endsOn: raw.endsOn, events };
        const id = form.dataset.calendar;
        await request(`/api/v1/units/${currentUnit}/academic/calendars${id ? `/${id}` : ""}`, { method: id ? "PUT" : "POST", body: JSON.stringify(payload) });
        dialog.close();
        toast("Calendário salvo.");
        await render();
      } catch (error) { reportError(error); }
    };
    document.querySelectorAll("[data-delete-calendar]").forEach(button => { button.onclick = async () => { if (!confirm("Excluir este calendário?")) return; try { await request(`/api/v1/units/${currentUnit}/academic/calendars/${button.dataset.deleteCalendar}`, { method: "DELETE" }); toast("Calendário excluído."); await render(); } catch (error) { reportError(error); } }; });
  }
  function bindPeriod() {
    const form = $("#period-form");
    if (!form) return;
    const dialog = $("#period-dialog");
    const title = dialog.querySelector("[data-period-title]");
    const open = period => {
      form.reset();
      form.dataset.period = period?.id || "";
      title.textContent = period ? "Editar período" : "Novo período";
      form.elements.year.value = period?.year || form.elements.year.options[0]?.value || "";
      form.elements.name.value = period?.name || "";
      form.elements.startsOn.value = period?.startsOn || "";
      form.elements.endsOn.value = period?.endsOn || "";
      dialog.showModal();
    };
    document.querySelectorAll("[data-open-period]").forEach(button => { button.onclick = () => open(null); });
    document.querySelectorAll("[data-edit-period]").forEach(button => {
      button.onclick = () => open((window.academicPeriods || []).find(item => Number(item.id) === Number(button.dataset.editPeriod)));
    });
    document.querySelectorAll("[data-close-period]").forEach(button => { button.onclick = () => dialog.close(); });
    form.onsubmit = async event => { event.preventDefault(); try { const raw = Object.fromEntries(new FormData(form)); const id = form.dataset.period; await request(`/api/v1/units/${currentUnit}/academic/periods${id ? `/${id}` : ""}`, { method: id ? "PUT" : "POST", body: JSON.stringify(raw) }); dialog.close(); toast(id ? "Período atualizado." : "Período criado."); await render(); } catch (error) { reportError(error); } };
    document.querySelectorAll("[data-delete-period]").forEach(button => { button.onclick = async () => { if (!confirm("Excluir este período?")) return; try { await request(`/api/v1/units/${currentUnit}/academic/periods/${button.dataset.deletePeriod}`, { method: "DELETE" }); toast("Período excluído."); await render(); } catch (error) { reportError(error); } }; });
  }
  function bindSchedule() {
    const form = $("#schedule-form");
    if (!form) return;
    const dialog = $("#schedule-dialog");
    const addMinutes = (time, minutes) => { const [h, m] = time.split(":").map(Number); const total = h * 60 + m + minutes; return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`; };
    const open = schedule => {
      form.reset();
      form.dataset.schedule = schedule?.id || "";
      const schoolClass = (window.academicClasses || []).find(item => Number(item.id) === Number(schedule?.classId));
      form.querySelector("[data-class-group]").value = schoolClass ? classGroupName(schoolClass) : "";
      form.querySelector("[data-class-id]").innerHTML = classOptionsFor(window.academicClasses || [], schoolClass ? classGroupName(schoolClass) : "", schedule?.classId);
      syncSubjects(form);
      form.elements.subjectId.value = schedule?.subjectId || "";
      form.elements.weekday.value = schedule?.weekday || 1;
      form.elements.startsAt.value = schedule?.startsAt || "07:00";
      form.elements.endsAt.value = schedule?.endsAt || "07:50";
      dialog.showModal();
    };
    document.querySelectorAll("[data-open-schedule]").forEach(button => { button.onclick = () => open(null); });
    document.querySelectorAll("[data-add-schedule]").forEach(button => { button.onclick = () => { open(null); form.elements.weekday.value = button.dataset.weekday || 1; form.elements.startsAt.value = button.dataset.start || "07:00"; form.elements.endsAt.value = addMinutes(button.dataset.start || "07:00", 50); }; });
    document.querySelectorAll("[data-edit-schedule]").forEach(button => { button.onclick = () => open((window.academicSchedules || []).find(item => Number(item.id) === Number(button.dataset.editSchedule))); });
    document.querySelectorAll("[data-close-schedule]").forEach(button => { button.onclick = () => dialog.close(); });
    form.onsubmit = async event => { event.preventDefault(); try { const raw = Object.fromEntries(new FormData(form)); delete raw.classGroup; const payload = { ...raw, classId: Number(raw.classId), subjectId: Number(raw.subjectId), weekday: Number(raw.weekday) }; const id = form.dataset.schedule; await request(`/api/v1/units/${currentUnit}/academic/schedules${id ? `/${id}` : ""}`, { method: id ? "PUT" : "POST", body: JSON.stringify(payload) }); dialog.close(); toast("Horário salvo."); await render(); } catch (error) { reportError(error); } };
    document.querySelectorAll("[data-delete-schedule]").forEach(button => { button.onclick = async () => { if (!confirm("Excluir este horário?")) return; try { await request(`/api/v1/units/${currentUnit}/academic/schedules/${button.dataset.deleteSchedule}`, { method: "DELETE" }); toast("Horário excluído."); await render(); } catch (error) { reportError(error); } }; });
  }
  function bindGenerate() {
    const form = $("#generate-form");
    if (!form) return;
    const dialog = $("#generate-dialog");
    document.querySelectorAll("[data-open-generate]").forEach(button => { button.onclick = () => dialog.showModal(); });
    document.querySelectorAll("[data-close-generate]").forEach(button => { button.onclick = () => dialog.close(); });
    form.onsubmit = async event => { event.preventDefault(); try { const raw = Object.fromEntries(new FormData(form)); await request(`/api/v1/units/${currentUnit}/academic/scheduled-lessons/generate`, { method: "POST", body: JSON.stringify({ classId: Number(raw.classId), from: raw.from, to: raw.to }) }); dialog.close(); toast("Aulas geradas."); await render(); } catch (error) { reportError(error); } };
  }
  function bindScheduledStatus() {
    document.querySelectorAll("[data-scheduled-status]").forEach(button => { button.onclick = async () => { try { await request(`/api/v1/units/${currentUnit}/academic/scheduled-lessons/${button.dataset.scheduledStatus}`, { method: "PUT", body: JSON.stringify({ status: button.dataset.status }) }); toast("Aula atualizada."); await render(); } catch (error) { reportError(error); } }; });
  }
  function bindRecords() {
    const form = $("#lesson-record-form");
    if (!form) return;
    const fill = record => {
      form.dataset.record = record?.id || "";
      form.reset();
      if (!record) return;
      const schoolClass = (window.lessonRecordClasses || []).find(item => Number(item.id) === Number(record.classId));
      form.querySelector("[data-class-group]").value = schoolClass ? classGroupName(schoolClass) : "";
      form.querySelector("[data-class-id]").innerHTML = classOptionsFor(window.lessonRecordClasses || [], schoolClass ? classGroupName(schoolClass) : "", record.classId);
      syncSubjects(form);
      form.elements.planId.value = record.planId || "";
      form.elements.subjectId.value = record.subjectId || "";
      form.elements.teacherId.value = record.teacherId || "";
      form.elements.date.value = record.date || "";
      form.elements.content.value = record.content || "";
      form.elements.activities.value = record.activities || "";
      form.elements.homework.value = (record.homework || []).map(item => item.title).join("\n");
      form.elements.occurrences.value = (record.occurrences || []).map(item => item.description).join("\n");
      form.elements.notes.value = record.notes || "";
    };
    document.querySelectorAll("[data-edit-record]").forEach(button => { button.onclick = () => { fill((window.lessonRecords || []).find(item => Number(item.id) === Number(button.dataset.editRecord))); form.scrollIntoView({ block: "start", behavior: "smooth" }); }; });
    document.querySelectorAll("[data-reset-record]").forEach(button => { button.onclick = () => fill(null); });
    form.onsubmit = async event => { event.preventDefault(); try { const raw = Object.fromEntries(new FormData(form)); delete raw.classGroup; const payload = { ...raw, planId: Number(raw.planId), classId: Number(raw.classId), subjectId: Number(raw.subjectId), teacherId: Number(raw.teacherId), meeting: null }; const id = form.dataset.record; await request(`/api/v1/units/${currentUnit}/lesson-records${id ? `/${id}` : ""}`, { method: id ? "PUT" : "POST", body: JSON.stringify(payload) }); toast(id ? "Registro atualizado." : "Aula registrada."); await render(); } catch (error) { reportError(error); } };
    const homeworkDialog = $("#homework-dialog");
    let homeworkRecord = null;
    document.querySelectorAll("[data-add-homework]").forEach(button => { button.onclick = () => { homeworkRecord = button.dataset.addHomework; $("#homework-form")?.reset(); homeworkDialog?.showModal(); }; });
    document.querySelectorAll("[data-close-homework]").forEach(button => { button.onclick = () => homeworkDialog?.close(); });
    const homeworkForm = $("#homework-form");
    if (homeworkForm) homeworkForm.onsubmit = async event => { event.preventDefault(); try { const raw = Object.fromEntries(new FormData(homeworkForm)); await request(`/api/v1/units/${currentUnit}/lesson-records/${homeworkRecord}/homework`, { method: "POST", body: JSON.stringify(raw) }); homeworkDialog.close(); toast("Tarefa adicionada."); await render(); } catch (error) { reportError(error); } };
    const occurrenceDialog = $("#occurrence-dialog");
    let occurrenceRecord = null;
    document.querySelectorAll("[data-add-occurrence]").forEach(button => { button.onclick = () => { occurrenceRecord = button.dataset.addOccurrence; $("#occurrence-form")?.reset(); occurrenceDialog?.showModal(); }; });
    document.querySelectorAll("[data-close-occurrence]").forEach(button => { button.onclick = () => occurrenceDialog?.close(); });
    const occurrenceForm = $("#occurrence-form");
    if (occurrenceForm) occurrenceForm.onsubmit = async event => { event.preventDefault(); try { const raw = Object.fromEntries(new FormData(occurrenceForm)); await request(`/api/v1/units/${currentUnit}/lesson-records/${occurrenceRecord}/occurrences`, { method: "POST", body: JSON.stringify({ ...raw, studentId: Number(raw.studentId) }) }); occurrenceDialog.close(); toast("Ocorrência registrada."); await render(); } catch (error) { reportError(error); } };
    document.querySelectorAll("[data-delete-record]").forEach(button => { button.onclick = async () => { if (!confirm("Excluir este registro de aula?")) return; try { await request(`/api/v1/units/${currentUnit}/lesson-records/${button.dataset.deleteRecord}`, { method: "DELETE" }); toast("Registro excluído."); await render(); } catch (error) { reportError(error); } }; });
  }
  window.bindPlanningExtended = function () {
    const filter = $("#planning-filter");
    if (filter) filter.onsubmit = event => {
      event.preventDefault();
      const raw = Object.fromEntries(new FormData(filter));
      const query = Object.entries(raw).filter(([, value]) => value).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&");
      location.hash = `aulas?tab=planejamento${query ? `&${query}` : ""}`;
    };
    const calendarFilter = $("#calendar-filter");
    if (calendarFilter) calendarFilter.onsubmit = event => {
      event.preventDefault();
      const raw = Object.fromEntries(new FormData(calendarFilter));
      const query = Object.entries(raw).filter(([, value]) => value).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&");
      location.hash = `calendario?view=${params().get("view") || "mes"}${query ? `&${query}` : ""}`;
    };
    bindPickers();
    bindPlanning();
    bindPlanActions();
    bindCalendar();
    bindPeriod();
    bindSchedule();
    bindGenerate();
    bindScheduledStatus();
    bindRecords();
    document.querySelectorAll("[data-print-page]").forEach(button => { button.onclick = () => window.print(); });
  };
})();
