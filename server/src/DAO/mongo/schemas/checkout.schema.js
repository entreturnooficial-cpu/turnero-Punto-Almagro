import mongoose from 'mongoose';
import { jsonOptions } from '../../../utils/to-json.util.js';
import { CHECKOUT_KINDS, CHECKOUT_STATUS } from '../../../utils/constants/payment.constants.js';

const { ObjectId } = mongoose.Schema.Types;

/** Lo que se alquila en un cobro de kind 'maquina', y hasta cuándo queda guardado mientras se paga. */
const rentalSchema = new mongoose.Schema(
  {
    machine: { type: ObjectId, ref: 'Machine', required: true },
    name: String,
    pricePerHour: Number,
    date: String,
    start: Number,
    end: Number,
    turn: { start: Number, end: Number }, // el horario del turno en el que se usa
    holdUntil: Date,
  },
  { _id: false },
);

/**
 * Un intento de cobro por Mercado Pago (o simulado). Su _id viaja como external_reference:
 * cuando MP avisa un pago, se sabe qué reservas cubre y no se aplica dos veces.
 *  - kind 'reserva': seña o total de una o varias reservas (semanas o días sumados, en un solo pago).
 *  - kind 'saldo': lo que falta de una reserva confirmada.
 *  - kind 'maquina': una máquina alquilada por horas para un turno confirmado (rental).
 */
export const checkoutSchema = new mongoose.Schema(
  {
    tenant: { type: ObjectId, ref: 'User', required: true },
    reservations: [{ type: ObjectId, ref: 'Reservation', required: true }],
    kind: { type: String, enum: CHECKOUT_KINDS, required: true },
    amount: { type: Number, required: true }, // total a cobrar
    amountEach: { type: Number, required: true }, // lo que corresponde a cada reserva
    provider: { type: String, enum: ['mercadopago', 'simulado'], required: true },
    status: { type: String, enum: CHECKOUT_STATUS, default: 'abierto', index: true },
    lastPaymentStatus: String, // último estado informado por MP (approved, rejected, in_process...)
    mpPreferenceId: String,
    mpAccount: String, // con qué cuenta de Mercado Pago se cobró (id de usuario de MP, o 'env')
    mpPaymentId: String,
    // Un pago aprobado se toma (takenAt) y se aplica a lo que se pagó (settledAt). Si queda tomado y sin aplicar, el
    // servidor se cortó en el medio: lo termina la tarea de cada minuto.
    takenAt: Date,
    settledAt: Date,
    url: String,
    rental: rentalSchema,
  },
  { timestamps: true },
);
checkoutSchema.index({ 'rental.machine': 1, 'rental.date': 1 }, { sparse: true });
checkoutSchema.set('toJSON', jsonOptions());
