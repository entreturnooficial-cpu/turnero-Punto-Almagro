import { describe, it, expect } from 'vitest';
import forge from 'node-forge';
import { loginAs, makeApp, seed } from './helpers.js';

function certificate() {
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date('2026-01-01');
  cert.validity.notAfter = new Date('2030-01-01');
  const subject = [
    { name: 'commonName', value: 'Entreturno' },
    { name: 'serialNumber', value: 'CUIT 20123456786' },
  ];
  cert.setSubject(subject);
  cert.setIssuer(subject);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  return forge.pki.certificateToPem(cert);
}

describe('datos de autorización ARCA', () => {
  it('obtiene el CUIT del certificado real para administración', async () => {
    await seed();
    const { app } = makeApp({ ARCA_CERT: certificate() });
    const admin = await loginAs(app, 'yanina');
    const res = await admin.get('/api/invoices/arca');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ mode: 'apagado', representativeCuit: '20123456786' });
    const professional = await loginAs(app, 'laura');
    expect((await professional.get('/api/invoices/arca')).status).toBe(403);
  });

  it('devuelve null sin certificado real o si no se puede leer', async () => {
    await seed();
    for (const overrides of [{ ARCA_TEST_CERT: certificate() }, { ARCA_CERT: 'inválido' }]) {
      const { app } = makeApp(overrides);
      const admin = await loginAs(app, 'yanina');
      const res = await admin.get('/api/invoices/arca');
      expect(res.status).toBe(200);
      expect(res.body.representativeCuit).toBeNull();
    }
  });
});
