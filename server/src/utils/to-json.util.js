/** Opciones de toJSON comunes: expone `id` como texto y saca `_id` y `__v`. */
export const jsonOptions = (extra) => ({
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = String(ret._id);
    delete ret._id;
    extra?.(ret);
    return ret;
  },
});
