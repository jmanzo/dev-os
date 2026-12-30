Follow these steps in order. They move the owner's client engagements from the old bitácoras into DevOS on cutover day.

1. Draft one import manifest per engagement folder under `projects/`, in the manifest shape, from its ficha and from the rows of the general bitácora's deadline table that name it. Save it in the day's archive folder as `<folder>.json`.
2. Leave out the folder of the owner's own product and every archived folder.
3. Map the ficha one field per line:
   - Estado: stage (Activo `active`, Esperando `waiting`, En pausa `paused`, Prospecto `identified`, `contacted`, `conversation` or `proposal` as the text supports).
   - Contacto: contacts, each with its engagement role.
   - Canal principal and Otras herramientas: channels with access hints, and `access` notes.
   - Contrato y facturación: `contract` notes, a weekly cap of hours included.
   - Fechas límite: tasks with due dates; the deadline flag only for a date committed to the client or set by a contract.
   - Compromisos recurrentes: `recurring` notes.
   - Reglas del cliente: `rule` notes.
   - Siguiente paso: open tasks, current only.
   - Depende de: a follow-up task (step 5).
   - Decisions still in force: `decision` notes.
   - Left out: Horas de la semana and every "Lo anterior" history.
4. A note holds at most 280 characters. Split longer contract terms into several `contract` notes; never cut text.
5. Import a wait as a task the owner owes, titled "Follow up with <contact>: <what is expected>", with no waiting on, due on its follow-up date. When neither the ficha nor the general bitácora gives a date, propose one and ask the owner.
6. Put each row of the deadline table in its manifest's tasks, or in `leftOut` with the reason.
7. Register `bitacora.md` as a document, and the older bitácora (`bitacora-<anything>.md`) too when the folder has one. Register no other file.
   When the check refuses a channel name, service line or source as `near_match`, write the value it is near. List it in `newValues` only when the owner confirms it is a different one.
8. Order of the day: start with the two manifests that share an organization. For each manifest, run `devos import <manifest> --projects <projects> --check` and show the owner the report. Load it with the same command without `--check` only after he approves it. Fix a refused manifest and check it again.
9. After the last load: run `devos freeze`, then call `standup` once, then run `devos drill` with the backup that standup took. Do not call `standup` before the last load, because the first standup of the day takes its backup. Run the drill right after that `standup` call, before any other write: do not follow its procedure (recording news, marking channels checked) until the drill prints `same`.
10. Show the owner the reduced instruction text for the DEV folder, and apply it only with his approval.
