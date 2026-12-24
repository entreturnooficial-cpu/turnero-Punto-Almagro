import mongoose from 'mongoose';
import { siteScope } from '../plugins/site-scope.plugin.js';
import { jsonOptions } from '../../../utils/to-json.util.js';
import { CHECKOUT_KINDS, CHECKOUT_STATUS } from '../../../utils/constants/payment.constants.js';

const { ObjectId } = mongoose.Schema.Types;

/**
 * Un intento de cobro por Mercado Pago (o simulado). Su _id viaja como external_reference:
 * cuando MP avisa un pago, se sabe qué reservas cubre y no se aplica dos veces.
 *  - kind 'reserva': seña o total de una o varias reservas (semanas o días sumados, en un solo pago).
 *  - kind 'saldo': lo que falta de una reserva confirmada.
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
    url: String,
  },
  { timestamps: true },
);
checkoutSchema.plugin(siteScope);
checkoutSchema.set('toJSON', jsonOptions());
