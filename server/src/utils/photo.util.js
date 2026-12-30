/** El número de una foto, el que va en su dirección. Sale del nombre del archivo y es distinto en cada una. */
export const photoId = ({ key }) => key.match(/([0-9a-f]{8})\.\w+$/)?.[1];

/** La lista de fotos guardada. Hasta el 30/12/2026 era una sola (single): si todavía no hay lista, es esa. */
export const photoList = (photos, single) => (photos?.length ? photos : single?.key ? [single] : []);
