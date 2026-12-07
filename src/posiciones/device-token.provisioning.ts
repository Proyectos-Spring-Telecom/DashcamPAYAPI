import { randomBytes } from 'crypto';
import { NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { hashDeviceToken } from './device-token.util';

type ConToken = { id: number; deviceTokenHash: string | null };

/**
 * D3-02 (remediación V3): alta/rotación de la credencial de dispositivo.
 * Genera 32 bytes aleatorios (base64url), guarda solo su SHA-256 y devuelve
 * el token en claro UNA sola vez. Emitir de nuevo invalida el anterior.
 */
export async function emitirDeviceToken<T extends ConToken>(
  repo: Repository<T>,
  id: number,
): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const res = await repo.update(id, {
    deviceTokenHash: hashDeviceToken(token),
  } as never);
  if (!res.affected) {
    throw new NotFoundException('Dispositivo no encontrado.');
  }
  return token;
}

/** Revoca la credencial: el dispositivo vuelve a depender del JWT. */
export async function revocarDeviceToken<T extends ConToken>(
  repo: Repository<T>,
  id: number,
): Promise<void> {
  const res = await repo.update(id, { deviceTokenHash: null } as never);
  if (!res.affected) {
    throw new NotFoundException('Dispositivo no encontrado.');
  }
}
