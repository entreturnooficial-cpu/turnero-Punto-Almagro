import { User } from './models/user.model.js';

/** Otra contraseña: borra el link para restablecerla y cierra las otras sesiones (sube tokenVersion). */
const newPassword = (passwordHash) => ({
  $set: { passwordHash },
  $unset: { resetTokenHash: 1, resetTokenExpires: 1 },
  $inc: { tokenVersion: 1 },
});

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

  /** Para cambiar la contraseña sabiendo la de ahora. */
  findByIdWithPassword(id) {
    return User.findById(id).select('+passwordHash');
  }

  findByEmail(email) {
    return User.findOne({ email });
  }

  create(data) {
    return User.create(data);
  }

  findMany({ role, status }) {
    const filter = { role };
    if (status) filter.status = status;
    return User.find(filter).sort({ status: 1, name: 1 });
  }

  findAdmins() {
    return User.find({ role: 'admin' });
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

  /** ¿Ese link ya se usó para confirmar una cuenta? */
  existsConfirmedWith(hash) {
    return User.exists({ emailTokenHash: hash, emailVerified: true });
  }

  /** El link queda anotado (ya no sirve para entrar): si lo vuelve a tocar, se le dice que ya está confirmado. */
  markEmailVerified(id) {
    return User.findOneAndUpdate({ _id: id }, { $set: { emailVerified: true } }, { returnDocument: 'after' });
  }

  /** Los datos que cambia la administradora (precio arreglado, teléfono, los fiscales) o la profesional desde «Tu cuenta». */
  updateProfile(id, patch) {
    return User.findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after' });
  }

  /** El domicilio fiscal que trajo ARCA, solo si sigue vacío (no pisa lo que haya cargado alguien). */
  async setAddressIfBlank(id, address) {
    const r = await User.updateOne(
      { _id: id, $or: [{ address: { $exists: false } }, { address: null }, { address: '' }] },
      { $set: { address } },
    );
    return r.modifiedCount === 1;
  }

  setResetToken(id, hash, expires) {
    return User.updateOne({ _id: id }, { resetTokenHash: hash, resetTokenExpires: expires });
  }

  findByValidResetToken(hash, now) {
    return User.findOne({ resetTokenHash: hash, resetTokenExpires: { $gt: now } });
  }

  /** Con el link que le llegó por mail. */
  resetPassword(id, passwordHash) {
    return User.findByIdAndUpdate(id, newPassword(passwordHash), { returnDocument: 'after' }).select(
      '+tokenVersion',
    );
  }

  /** Sabiendo la de ahora: solo si sigue siendo esa (currentHash). Si entre medio se cambió desde otro lado, null. */
  changePassword(id, currentHash, passwordHash) {
    return User.findOneAndUpdate({ _id: id, passwordHash: currentHash }, newPassword(passwordHash), {
      returnDocument: 'after',
    }).select('+tokenVersion');
  }
}

export const userDao = new UserMongoDao();
