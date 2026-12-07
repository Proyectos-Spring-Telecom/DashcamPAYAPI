const encolar = jest.fn();
const cerrar = jest.fn();
let alPerderse: (c: any, m: string) => void;
jest.mock('./mail-cola', () => ({
  ...jest.requireActual('./mail-cola'),
  MailCola: jest.fn().mockImplementation((_u, _e, perder) => {
    alPerderse = perder;
    return { encolar, cerrar };
  }),
}));
const sendMail = jest.fn();
jest.mock('nodemailer', () => ({ createTransport: () => ({ sendMail }) }));

import { MailService } from './mail.service';

describe('MailService (H-55)', () => {
  const env = { ...process.env };
  beforeEach(() => {
    jest.clearAllMocks();
    process.env = {
      ...env,
      SMTP_PASSWORD: 'x',
      E_MAIL: 'no-reply@example.com',
      FRONTEND_BASE_URL: 'https://app.example.com',
    };
  });
  afterAll(() => {
    process.env = env;
  });

  it('con REDIS_URL encola y no envía en el proceso', async () => {
    process.env.REDIS_URL = 'redis://localhost:6379';
    const s = new MailService();
    s.onModuleInit();
    await s.sendResetPasswordEmail('a@example.com', 'Ana', 'tok');
    expect(encolar).toHaveBeenCalledTimes(1);
    expect(encolar.mock.calls[0][0]).toMatchObject({
      to: 'a@example.com',
      subject: 'Restablecer Contraseña',
    });
    expect(encolar.mock.calls[0][0].html).toContain('#token=tok');
    expect(sendMail).not.toHaveBeenCalled();
    await s.onModuleDestroy();
    expect(cerrar).toHaveBeenCalled();
  });

  it('si encolar falla, envía directo', async () => {
    process.env.REDIS_URL = 'redis://localhost:6379';
    encolar.mockRejectedValueOnce(new Error('Redis caído'));
    sendMail.mockResolvedValueOnce({});
    const s = new MailService();
    s.onModuleInit();
    await s.sendResetPasswordEmail('a@example.com', 'Ana', 'tok');
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it('sin REDIS_URL envía directo y no reintenta un 5xx', async () => {
    delete process.env.REDIS_URL;
    sendMail.mockRejectedValue(
      Object.assign(new Error('550 no existe'), { responseCode: 550 }),
    );
    const s = new MailService();
    s.onModuleInit();
    await expect(
      s.sendResetPasswordEmail('x@example.com', 'X', 't'),
    ).rejects.toThrow('550');
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(s.getFallosDefinitivos()).toBe(1);
  });

  it('un trabajo perdido en la cola incrementa el contador', () => {
    process.env.REDIS_URL = 'redis://localhost:6379';
    const s = new MailService();
    s.onModuleInit();
    alPerderse({ subject: 'X' }, 'SMTP 550');
    expect(s.getFallosDefinitivos()).toBe(1);
  });
});
