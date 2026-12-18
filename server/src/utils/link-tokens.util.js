/**
 * Tapa los códigos de los enlaces de un mail (para elegir contraseña o para confirmar el mail): con uno de esos
 * enlaces se entra a la cuenta de esa persona, así que no se guardan en el registro de mails ni salen en un archivo.
 */
export const hideLinkTokens = (text) => String(text ?? '').replace(/([?&]token=)[\w-]+/g, '$1(oculto)');
