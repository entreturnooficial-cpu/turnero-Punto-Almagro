import { User } from './models/user.model.js';

class UserMongoDao {
  findById(id) {
    return User.findById(id);
  }

  /** Para validar la sesión: incluye tokenVersion. */
  findByIdForSession(id) {
    return User.findById(id).select('+tokenVersion');
  }

  /** Para el login: incluye el hash de la contraseña. */
  findByEmailWithPassword(email) {
    return User.findOne({ email }).select('+passwordHash +tokenVersion');
  }

  findByEmail(email) {
    return User.findOne({ email });
  }

  existsByEmail(email) {
    return User.exists({ email });
  }

  create(data) {
    return User.create(data);
  }

  findMany({ role, status }) {
    const filter = { role };
    if (status) filter.status = status;
    return User.find(filter).populate('category', 'name pricePerHour').sort({ status: 1, name: 1 });
  }

  findAdmins() {
    return User.find({ role: 'admin' });
  }

  /** Las cuentas de administración con ese mail, con lo que hace falta para entrar. Mira la de todos los consultorios (runUnscoped). */
  findAdminsByEmail(email) {
    return User.find({ email, role: 'admin' }).select('+passwordHash +tokenVersion').limit(20);
  }

  existsAdmin() {
    return User.exists({ role: 'admin' });
  }

  findPendingTenants() {
    return User.find({ role: 'tenant', status: 'pendiente' }).sort({ createdAt: 1 });
  }

  updateStatus(id, status) {
    return User.findByIdAndUpdate(id, { status }, { returnDocument: 'after' });
  }

  setEmailToken(id, hash, expires) {
    return User.updateOne({ _id: id }, { emailTokenHash: hash, emailTokenExpires: expires });
  }

  findByValidEmailToken(hash, now) {
    return User.findOne({ emailTokenHash: hash, emailTokenExpires: { $gt: now }, emailVerified: false });
  }

  markEmailVerified(id) {
    return User.findOneAndUpdate(
      { _id: id },
      { $set: { emailVerified: true }, $unset: { emailTokenHash: 1, emailTokenExpires: 1 } },
      { returnDocument: 'after' },
    );
  }

  /** Categoría y datos fiscales (los cambia la administradora). */
  updateProfile(id, patch) {
    return User.findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after' }).populate(
      'category',
      'name pricePerHour',
    );
  }

  /** El domicilio fiscal que trajo ARCA, solo si sigue vacío (no pisa lo que haya cargado alguien). */
  async setAddressIfBlank(id, address) {
    const r = await User.updateOne(
      { _id: id, $or: [{ address: { $exists: false } }, { address: null }, { address: '' }] },
      { $set: { address } },
    );
    return r.modifiedCount === 1;
  }

  countByCategory(categoryId) {
    return User.countDocuments({
      category: categoryId,
      role: 'tenant',
      status: { $in: ['pendiente', 'aprobado'] },
    });
  }

  setResetToken(id, hash, expires) {
    return User.updateOne({ _id: id }, { resetTokenHash: hash, resetTokenExpires: expires });
  }

  findByValidResetToken(hash, now) {
    return User.findOne({ resetTokenHash: hash, resetTokenExpires: { $gt: now } });
  }

  /** Cambia la contraseña, borra el token y cierra las otras sesiones (sube tokenVersion). */
  resetPassword(id, passwordHash) {
    return User.findByIdAndUpdate(
      id,
      {
        $set: { passwordHash },
        $unset: { resetTokenHash: 1, resetTokenExpires: 1 },
        $inc: { tokenVersion: 1 },
      },
      { returnDocument: 'after' },
    ).select('+tokenVersion');
  }
}

export const userDao = new UserMongoDao();
