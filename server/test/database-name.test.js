import { describe, it, expect } from 'vitest';
import { dbNameFromUri, isTestDbName, resolveDatabase } from '../src/utils/database-name.util.js';

const URI =
  'mongodb://user:p%40ss@h1.mongodb.net:27017,h2.mongodb.net:27017/turnero-onzari?tls=true&replicaSet=rs0';

describe('nombre de la base', () => {
  it('lee el nombre de la cadena de conexión (estándar, SRV o sin nombre)', () => {
    expect(dbNameFromUri(URI)).toBe('turnero-onzari');
    expect(dbNameFromUri('mongodb+srv://u:p@cluster.x.mongodb.net/turnero-onzari-dev?retryWrites=true')).toBe(
      'turnero-onzari-dev',
    );
    expect(dbNameFromUri('mongodb+srv://u:p@cluster.x.mongodb.net/?retryWrites=true')).toBeNull();
    expect(dbNameFromUri('mongodb://localhost:27017')).toBeNull();
  });

  it('reconoce las bases de prueba por el nombre', () => {
    for (const n of ['turnero-onzari-dev', 'turnero_onzari_test', 'onzari-prueba', 'test'])
      expect(isTestDbName(n)).toBe(true);
    for (const n of ['turnero-onzari', 'developers', 'contest', null]) expect(isTestDbName(n)).toBe(false);
  });

  it('en desarrollo no deja usar la base de producción', () => {
    expect(resolveDatabase({ MONGODB_URI: URI, isProd: false }).error).toMatch(/parece la de producción/);
    expect(resolveDatabase({ MONGODB_URI: URI, MONGODB_DB: 'turnero-onzari-dev', isProd: false })).toEqual({
      name: 'turnero-onzari-dev',
    });
  });

  it('en producción usa MONGODB_DB o la de la cadena, y exige un nombre', () => {
    expect(resolveDatabase({ MONGODB_URI: URI, isProd: true })).toEqual({ name: 'turnero-onzari' });
    expect(resolveDatabase({ MONGODB_URI: URI, MONGODB_DB: 'otra', isProd: true })).toEqual({ name: 'otra' });
    expect(resolveDatabase({ MONGODB_URI: 'mongodb+srv://u:p@c.mongodb.net/', isProd: true }).error).toMatch(
      /MONGODB_DB/,
    );
  });
});
