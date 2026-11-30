# Memoria del proyecto: Turnero de boxes, Dra. Yanina Onzari

> Pegá este archivo al inicio de una sesión nueva para retomar el proyecto desde acá.

## Contexto
- **Yanina Onzari** es médica esteticista, especialista en caída de pelo (mesoterapia, entre otros tratamientos). Su especialidad no influye en esta página.
- Tiene un **consultorio propio con 3 boxes** y quiere **alquilarlos a otros profesionales** ("inquilinos") para cobrar por el uso del espacio.
- **Todavía no es clienta.** La idea es armar una **demo** para mostrársela y convencerla. Los días, horarios y valores de la demo son de simulación.
- Existe otra conversación anterior (en la PC del usuario) donde se habló de ella y de una app de turnos. Esa información todavía no se juntó con esta y se va a sumar más adelante.

## Qué es la página
Un "turnero" tipo Google Calendar con login, donde cada inquilino reserva solo, ve únicamente los horarios disponibles y paga para reservar.

## Decisiones tomadas

### Usuarios y acceso
- Cada persona tiene usuario y contraseña.
- **Administradora (Yanina):** ve y gestiona todo.
- **Inquilinos:** se registran, pero **solo pueden reservar después de que Yanina los aprueba** (tras una entrevista).

### Calendario y turnos
- **3 boxes**, cada uno con su propia agenda.
- Turnos **fijos de 4 horas** por ahora, pero **la duración tiene que ser configurable** desde el panel (2 h o lo que se pida).
- Yanina puede **bloquear los horarios en que ella usa el consultorio**.
- Si le queda un rato libre (por ejemplo 2 horas), puede **publicarlo como disponible** aunque no tenga la duración estándar.
- Los turnos de otros se muestran solo como **"Ocupado"**, sin nombre ni servicio, para evitar disputas por precios o servicios.
- Nadie puede borrar turnos ajenos. Cada inquilino maneja los suyos; Yanina, todos.

### Precio (demo)
- **$10.000 ARS por hora** (valor de prueba). Un turno de 4 h cuesta $40.000.

### Pagos
- Se puede dejar **seña del 50%** o **pagar el total**.
- **Mercado Pago** como medio principal (simulado en la demo).
- **Transferencia:** el inquilino ve el CBU o alias de Yanina, **sube el comprobante** (foto o PDF) y escribe el número de operación. El turno queda **"Pendiente de verificación"** (ya ocupado para los demás) y Yanina lo aprueba o lo rechaza desde su panel. Se avisa por mail en los dos casos; si no lo verifica en unas 24 h, recibe un recordatorio.

### Política de cancelación (confirmada)
| | Cancela con 7 días o más | Cancela con menos de 7 días |
|---|---|---|
| Pagó seña (50%) | Se devuelve la seña | No se devuelve |
| Pagó el total | Se devuelve el 100% | Se devuelve el 50% |

### Limpieza y reglas
- La limpieza la hacen los **inquilinos** (dejar todo limpio y ordenado).
- Al reservar, el inquilino **acepta los términos y condiciones**, que incluyen esto.
- El **reglamento detallado** se le pide a Yanina (está en el mensaje de abajo).

### Notificaciones
- **Sin WhatsApp.** Las notificaciones van **dentro de la app** y también **por mail** a cada usuario: confirmación, recordatorios, cancelaciones, verificación de transferencias.

### Diseño
- **Sin logo por ahora.**
- Tiene que verse y funcionar bien en el **celular**.

## Plan de la demo
Una página interactiva (que se pueda abrir desde el celular o la PC) con datos de ejemplo:
- **Pantalla de login** con usuarios de prueba: "Administradora" e "Inquilino".
- **Vista del inquilino:** calendario semanal de los 3 boxes (libres y ocupados) → reservar → aceptar condiciones → pagar (Mercado Pago simulado o transferencia con comprobante) → "Mis reservas", con la opción de cancelar aplicando la política.
- **Vista de la administradora:** calendario con nombres; bloquear horarios propios y publicar ratos libres sueltos; solicitudes de inquilinos para aprobar; transferencias para verificar; ingresos del mes; ajustes (precio, duración de turnos, horarios).
- **Bandeja de mails simulada**, para mostrar qué aviso le llega a cada uno.
- En la demo, los pagos y los mails son simulados. Si se concreta, se conecta Mercado Pago de verdad y el envío de mails.

## Sugerencias extra (para proponer más adelante)
- Si alguien reserva y no paga en un plazo (por ejemplo 30 min), el turno se libera solo.
- Sincronización con el Google Calendar de Yanina.
- Reservas fijas recurrentes ("todos los martes a la tarde").
- Historial de reservas, pagos y comprobantes para cada inquilino.
- Packs o abono mensual con descuento.

## Mensaje final para Yanina (listo para mandar)

> Holis Yani!! ¿Cómo estás? 😊
>
> Estuve pensando en lo de la página para alquilar los boxes y te estoy armando una demo para que la veas y me digas qué te parece.
>
> Así la estoy pensando:
> - Cada profesional entra con su usuario y contraseña. Vos tenés el de administradora y ves todo.
> - Solo pueden reservar los que vos aprobás después de la entrevista.
> - Ven el calendario de los 3 boxes con los horarios libres y reservan solos, en turnos de 4 horas (se puede cambiar a 2 h o lo que quieras).
> - Vos podés bloquear los horarios en que usás el consultorio, y si te queda un rato libre (por ejemplo 2 horas), lo publicás como disponible para que alguien lo pueda reservar.
> - Pagan por Mercado Pago o por transferencia, subiendo el comprobante para que vos lo verifiques desde tu panel.
> - Pueden dejar seña del 50% o pagar el total.
> - Los turnos de los demás aparecen solo como "Ocupado", sin nombre ni servicio, para cuidar la privacidad de cada uno.
> - Al reservar aceptan los términos y condiciones (dejar el box limpio y ordenado, etc.).
> - Todos reciben avisos por mail: reserva confirmada, recordatorios, cancelaciones.
>
> Para las cancelaciones había pensado esto:
> - Con 7 días o más de anticipación: se devuelve todo lo pagado (seña o total).
> - Con menos de 7 días: si dejó seña, no se devuelve; si pagó el total, se devuelve el 50%.
>
> Para que la demo quede lo más parecida a lo que necesitás, si podés pasame:
> 1. **Reglamento de uso** del consultorio: limpieza, llaves, puntualidad, qué se puede usar y qué no, lo que se te ocurra.
> 2. **Qué tiene cada box**: camilla, equipos, aparatología, lavatorio, etc. ¿Son iguales o alguno es distinto?
> 3. **Días y horarios** en que estarían disponibles para alquilar.
> 4. ¿Tenés días u horarios fijos en los que usás vos el consultorio? Así ya los dejo bloqueados.
> 5. ¿Te interesaría que puedan reservar fijo, tipo "todos los martes a la tarde"?
> 6. ¿Necesitás hacerles factura?
> 7. ¿Qué te parece la política de cancelación? ¿La cambiarías?
> 8. Si tenés **fotos de los boxes**, mandámelas, que quedan muy bien en la página.
>
> No hay apuro, contestame cuando puedas (por audio si te queda más cómodo) 💪

## Pendientes
- [ ] Mandarle el mensaje a Yanina y esperar sus respuestas.
- [ ] Juntar la información de la conversación anterior (en la PC del usuario).
- [ ] Construir la demo.
