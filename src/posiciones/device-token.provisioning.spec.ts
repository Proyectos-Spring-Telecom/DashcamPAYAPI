import { NotFoundException } from '@nestjs/common';
import {
  emitirDeviceToken,
  revocarDeviceToken,
} from './device-token.provisioning';
import { tokenCoincide } from './device-token.util';

describe('device-token provisioning (D3-02)', () => {
  it('emite un token aleatorio y guarda solo su hash', async () => {
    const update = jest.fn().mockResolvedValue({ affected: 1 });
    const token = await emitirDeviceToken({ update } as any, 7);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const guardado = update.mock.calls[0][1].deviceTokenHash as string;
    expect(guardado).not.toContain(token);
    expect(tokenCoincide(token, guardado)).toBe(true);
    const otro = await emitirDeviceToken({ update } as any, 7);
    expect(otro).not.toBe(token);
  });

  it('404 si el dispositivo no existe', async () => {
    const update = jest.fn().mockResolvedValue({ affected: 0 });
    await expect(emitirDeviceToken({ update } as any, 9)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      revocarDeviceToken({ update } as any, 9),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
