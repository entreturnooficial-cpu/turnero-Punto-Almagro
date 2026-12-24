/** Opciones de toJSON comunes: expone `id` como texto y saca `_id`, `__v` y el consultorio (dato interno). */
export const jsonOptions = (extra) => ({
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = String(ret._id);
    delete ret._id;
    delete ret.site;
    extra?.(ret);
    return ret;
  },
});
