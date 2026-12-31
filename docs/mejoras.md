# Mejoras y sugerencias

Revisión completa de la demo pensando en su objetivo: **convencer a la Dra. Yanina Onzari** (todavía no es clienta) mostrándole la página andando en una notebook, y que los socios la puedan ver y seguir trabajando en ella.

## Lo que se agregó en esta versión

### Para presentar la demo
| Mejora | Por qué |
|---|---|
| **Panel de presentación** (botón "Presentación", abajo a la derecha) | Cambiar de usuario con un toque (Yanina, Laura, Martín, Carolina) sin salir y volver a entrar. Trae un **recorrido de 8 pasos** que se tilda solo a medida que se hace cada cosa, con botón "Ir" que lleva a la pantalla correcta. |
| **Vista celular** | Desde la notebook se puede mostrar exactamente cómo se ve en un teléfono, dentro de un marco de celular, sin cambiar de dispositivo. |
| **Calculadora de ganancias** | El argumento de venta más fuerte: con precio, horas, días, ocupación y cantidad de boxes calcula el ingreso por semana, mes, año y por box. Está en la pantalla de ingreso, en el Resumen y en el panel. Con "Usar este precio en la demo" se aplica a toda la agenda. |
| **Aviso "Se envió un mail"** | Cada vez que el sistema manda un mail aparece un aviso; tocándolo se ve el mail. |
| **Mails con diseño de mail real** | Encabezado con la marca, botón y pie, en lugar de texto plano. |

### Para los inquilinos
| Mejora | Por qué |
|---|---|
| **Reservas fijas semanales** | En el primer paso se elige "Solo este día" o "4 semanas". Se ve qué fechas están libres (las ocupadas se saltean) y el total se calcula solo. Ideal para profesionales estables. |
| **Agregar días** | En el mismo paso, "Agregar días" muestra la semana con el mismo consultorio y horario: se tocan los días libres (por ejemplo miércoles y jueves) y se pagan todos juntos, sin reservar cada uno por separado. Con "4 semanas", cada día sumado también se repite esas semanas (miércoles a sábado durante 4 semanas son 16 turnos) y se ve en una grilla con una fila por semana; las fechas ocupadas se saltean. Hasta 56 turnos por reserva. Si una máquina elegida está ocupada alguno de esos días, avisa cuál y no se cobra. |
| **Seña como beneficio** | Yanina elige desde cuántos turnos juntos se puede dejar seña: siempre, desde 2, 3 o 4, o nunca. Por ejemplo, quien fija el turno 4 semanas paga la mitad y quien reserva uno suelto paga el total. Al reservar se avisa: "Fijándolo 4 semanas podés pagar ahora solo el 50%". Las semanas que se saltean por feriado o por estar ocupadas cuentan igual. |
| **Tope de la seña** | Si una reserva, sumada a lo que la profesional todavía debe de otras, pasa el monto que fija Yanina en Ajustes ($280.000 al empezar), se paga completa: así nadie deja solo la seña de una reserva grande, ni la parte en varias chicas para esquivarlo. La opción de seña aparece apagada y dice por qué. |
| **Equipos por hora** | En «Equipos» se alquila un equipo solo por las horas que hace falta, dentro de un turno ya reservado: se ve qué horas están libres, se paga por Mercado Pago y se puede quitar sin cancelar el turno. Dos profesionales pueden usar el mismo equipo la misma mañana a distinta hora. |
| **Fotos del lugar** | Antes de pedir acceso ya se ve el lugar por dentro: la recepción, la sala de espera y los consultorios. Adentro, cada consultorio tiene sus fotos, que se pasan con el dedo y se ven en grande. Yanina las suma, las ordena y las quita en Ajustes. |
| **Lista de espera** | Al tocar un horario "Ocupado" se puede pedir "Avisame si se libera". Si alguien cancela, se rechaza un pago o Yanina libera el horario, le llega un mail y una notificación. |
| **Agregar a Google Calendar** | Cada reserva próxima tiene un botón para sumarla al calendario del celular. |
| **Etiqueta "Semanal" o "Varios días"** | Las reservas hechas juntas se identifican en "Mis reservas": "Semanal" si caen todas el mismo día de la semana y "Varios días" si se sumaron días distintos. |

### Para Yanina
| Mejora | Por qué |
|---|---|
| **Día, semana o mes** | La profesional, en Reservar, y la administradora, en su Agenda, eligen cómo mirarla. La semana muestra los 7 días y se reserva tocando un horario; la administradora también puede ver un tablero con todos los boxes juntos. En el mes, cada día dice cuántos turnos libres quedan y qué hay anotado (la profesional ve solo lo suyo). Tocando un día se abre en detalle. |
| **Reservar para un inquilino** | Desde un horario libre: elige al profesional, si cobró todo, la seña o nada, y si fue en efectivo o por transferencia. Al inquilino le llega el mail. |
| **Devoluciones** | Botón "Ya la devolví": la devolución sale de la lista y se le avisa al inquilino. |
| **Ficha de cada inquilino** | Tocando el nombre se ve el total abonado, las horas usadas, las cancelaciones y sus próximos turnos. |
| **Deshacer** | Al bloquear, liberar o publicar un horario, el aviso trae "Deshacer" por unos segundos. |
| **Próximos turnos clickeables** | En el Resumen, cada turno abre su detalle. |

### Calidad
- Se puede usar con teclado: el foco queda dentro de la ventana abierta y Escape la cierra.
- El diseño de celular usa *container queries*, así se ve igual en un celular real y en la vista celular de la notebook.
- Probado en computadora y celular, en modo claro y oscuro, y sin internet.

## Sugerencias para conversar con Yanina

1. **Reglamento definitivo**: reemplazar los términos de ejemplo (Ajustes → Términos y condiciones).
2. **Qué tiene cada box y para qué es ideal**: se carga en Ajustes → Boxes, junto con sus fotos.
3. **Horarios reales y sus horarios fijos**: para dejar bloqueados de entrada los momentos en que usa el consultorio.
4. **Precio por franja**: ¿cobrar distinto la tarde o el sábado? Hoy hay un solo precio por hora.
5. **Abono mensual o packs** con descuento para inquilinos estables (complementa las reservas semanales).
6. **Facturación**: si necesita emitir factura o recibo por cada pago.
7. **Qué pasa si ella cancela**: hoy se devuelve todo lo abonado.
8. **Pagos no confirmados**: liberar automáticamente una reserva por transferencia si no se verifica en X horas.

## Para pasar de demo a sistema real

- Servidor y base de datos compartida (por ejemplo, Supabase o Firebase). `js/store.js` ya concentra toda la lógica para reemplazarla por llamadas al servidor.
- Login seguro con recuperación de contraseña.
- Mercado Pago real (Checkout Pro) con avisos de pago y devoluciones.
- Envío de mails real (por ejemplo, Resend) y recordatorios automáticos el día anterior.
- Guardado de comprobantes en un almacenamiento de archivos.
- Dominio propio y hosting.
