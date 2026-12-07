// src/email/email.service.ts

import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { escapeHtml } from 'src/common/html-escape';
import { esRechazoPermanente, MailCola } from './mail-cola';

@Injectable()
export class MailService implements OnModuleInit, OnModuleDestroy {
  private transporter: nodemailer.Transporter;

  private readonly logger = new Logger(MailService.name);
  private fallosDefinitivos = 0;
  private cola: MailCola | null = null;

  /**
   * H-55 (remediación V3): con REDIS_URL el correo va a una cola persistente
   * BullMQ (ver mail-cola.ts). Sin Redis, o si encolar falla, se envía en el
   * proceso con 3 intentos. En ambos casos un fallo definitivo deja
   * MAIL_PERDIDO en el log (sin el destinatario) e incrementa un contador.
   */
  onModuleInit(): void {
    const url = process.env.REDIS_URL;
    if (!url || process.env.MAIL_QUEUE_ENABLED === 'false') return;
    this.cola = new MailCola(
      url,
      (c) => this.transporter.sendMail(c),
      (c, motivo) => this.registrarPerdido(c.subject, motivo),
    );
    this.logger.log('Correo vía cola BullMQ (REDIS_URL).');
  }

  async onModuleDestroy(): Promise<void> {
    await this.cola?.cerrar();
  }

  private registrarPerdido(asunto: unknown, motivo: string): void {
    this.fallosDefinitivos++;
    this.logger.error(
      `MAIL_PERDIDO asunto="${String(asunto ?? '')}" motivo="${motivo}" fallos=${this.fallosDefinitivos}`,
    );
  }

  private async enviarConReintentos(
    opts: nodemailer.SendMailOptions,
  ): Promise<unknown> {
    if (this.cola) {
      try {
        await this.cola.encolar({
          from: typeof opts.from === 'string' ? opts.from : undefined,
          to: String(opts.to),
          subject: String(opts.subject ?? ''),
          html: String(opts.html ?? ''),
        });
        return;
      } catch (e) {
        this.logger.warn(
          `No se pudo encolar el correo; se envía directo: ${(e as Error).message}`,
        );
      }
    }
    return this.enviarDirecto(opts);
  }

  private async enviarDirecto(
    opts: nodemailer.SendMailOptions,
  ): Promise<unknown> {
    const esperas = [0, 2000, 10000];
    let ultimo: unknown;
    for (const ms of esperas) {
      if (ms) await new Promise((r) => setTimeout(r, ms));
      try {
        return await this.transporter.sendMail(opts);
      } catch (e) {
        ultimo = e;
        // 5xx permanente (buzón inexistente, rechazo): no reintentar.
        if (esRechazoPermanente(e)) break;
      }
    }
    this.registrarPerdido(
      opts.subject,
      (ultimo as Error)?.message ?? 'desconocido',
    );
    throw ultimo;
  }

  getFallosDefinitivos(): number {
    return this.fallosDefinitivos;
  }
  private avisoFrontend = false;

  /**
   * WP-3.15d: en producción FRONTEND_BASE_URL es obligatorio (Joi lo exige y
   * aquí se falla en vez de mandar enlaces al entorno /dev). Fuera de
   * producción se conserva el valor anterior con un aviso.
   */
  private frontendBaseUrl(): string {
    const v = process.env.FRONTEND_BASE_URL;
    if (v) return v.replace(/\/$/, '');
    if (process.env.NODE_ENV === 'production') {
      throw new Error('FRONTEND_BASE_URL no configurado');
    }
    if (!this.avisoFrontend) {
      this.avisoFrontend = true;
      this.logger.warn(
        'FRONTEND_BASE_URL no configurado; se usa https://dashcampay.com/dev',
      );
    }
    return 'https://dashcampay.com/dev';
  }

  constructor() {
    const smtpPassword =
      process.env.SMTP_PASSWORD ||
      process.env.E_MAIL_PASSWORD ||
      process.env.E_MAIL_PASS;

    if (!smtpPassword) {
      throw new Error(
        'Falta la contraseña SMTP: define SMTP_PASSWORD (o E_MAIL_PASSWORD / E_MAIL_PASS) en el entorno',
      );
    }

    this.transporter = nodemailer.createTransport({
      host: process.env.HOST, // o tu proveedor SMTP
      port: Number(process.env.SMTP) || 465,
      secure: true,
      auth: {
        user: process.env.E_MAIL,
        pass: smtpPassword,
      },
    });
  }

  async sendConfirmationEmail(
    to: string,
    name: string,
    token: string,
    codigo: string,
  ) {
    const safeName = escapeHtml(name);
    const safeCodigo = escapeHtml(codigo);
    // WP-3.15d: el token va en el fragmento (#), que el navegador no envía al
    // servidor ni a terceros (Referer, logs de proxy/CDN).
    const _url = `${this.frontendBaseUrl()}/login/verify#token=${encodeURIComponent(token)}`;
    await this.enviarConReintentos({
      from: `<${process.env.E_MAIL}>`,
      to,
      subject: '¡Bienvenido!',
      html: `
<!DOCTYPE html>
<html lang="en">

<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Verificación</title>
</head>

<body style="font-family: 'Open Sans', sans-serif;">
    <table width="100%" cellpadding="0" cellspacing="0">
        <tr>
            <td align="center">
                <table width="550px"
                    style="background-color: #FFFFFF; border-radius: 13px; box-shadow: rgba(100, 100, 111, 0.2) 0px 7px 29px 0px;"
                    cellpadding="0" cellspacing="0">
                    <!-- Header -->
                    <tr>
                        <td style="background-color: #1F5AA8; color: #FFFFFF; padding: 1rem; ">
                            <a href="#">
                                <img src="https://dashcamsys.s3.us-east-2.amazonaws.com/logos/DashCamPayWhite+trasparente+large.png" alt="logo"
                                    style="height: 60px;">
                            </a>
                        </td>
                    </tr>
                    <!-- Body -->
                    <tr>
                        <td style="padding: 0 2rem; " align="center">
                            <h5 style="color: #1F5AA8; font-size: 30px; text-align:center">
                                ¡Bienvenido, ${safeName}!
                            </h5>
                            <p
                                style="font-family: 'Open Sans', sans-serif; font-size: 16px; text-align: center; margin-top: -30px;">
                                Gracias por registrarte en <strong>Dashcam.</strong></p>
                            <p style="font-size:16px; margin:15px 0 25px 0;">Para confirmar tu cuenta,
                                utiliza el siguiente código de verificación:</p>
                            <table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center">
                                <tr>
                                    <td
                                        style="background-color:#A6CE39; color:#ffffff; font-size:28px; font-weight:bold; padding:18px 25px; border-radius:10px; letter-spacing:8px; font-family:monospace;">
                                        ${safeCodigo}
                                    </td>
                                </tr>
                            </table>
                            <p style="font-size:15px; color:#555555; margin:30px 0 0 0;">Ingresa este código en la
                                página de confirmación para activar tu cuenta.</p>
                    </tr>
                    <!-- Divider -->
                    <tr>
                        <td style="padding: 0 2rem; ">
                            <hr
                                style="border: none; height: 2px; background-color: rgba(226, 226, 226, 0.589); margin-top: 25px;">
                        </td>
                    </tr>
                    <!-- Nota -->
                    <tr>
                        <td style="padding:0 30px 25px 30px; color:#666666; font-size:14px; text-align:left;">
                            <p style="margin:0 0 10px 0;"><strong>Nota:</strong> Este correo fue enviado
                                automáticamente. Por favor, no respondas a este mensaje.</p>
                            <p style="margin:0;">Si no solicitaste esta verificación, puedes ignorar este correo
                                electrónico.</p>
                        </td>
                    </tr>
                    <!-- Footer -->
                    <tr>
                        <td style="background-color: #1F5AA8; color: #FFFFFF; padding: 2rem; " align="center">
                            <!-- Contenido del footer aquí -->
                            <h5
                                style="color: #FFFFFF; margin: 0; font-family: 'Open Sans', sans-serif; font-size: 13px;">
                                <b>Gracias
                                    por registrarte con nosotros.</b></h5><br>
                            <p style="margin: 0; font-size: 13px; font-family: 'Open Sans', sans-serif;">Si necesita
                                ayuda o tiene
                                preguntas, siempre nos complace poder ayudarle. Comuníquese con nosotros enviándonos un
                                correo
                                electrónico a ventas@mexicodashcam.com</p>
                            <p style="margin: 0; font-size: 13px; font-family: 'Open Sans', sans-serif;">Atentamente,
                            </p>
                            <p style="margin: 0; font-size: 13px; font-family: 'Open Sans', sans-serif;">© Dashcam</p>
                            <br>
                            <p style="margin: 0; font-size: 9px; font-family: 'Open Sans', sans-serif;">Dascam — Paseo de la Constitución #11 Int: 116B Col. Arboledas del Parque, Querétaro.
                                RFC:GSI150805UJA</p>
                            <!-- Redes sociales y más -->
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>

</html>

      `,
    });
  }

  async sendResetPasswordEmail(to: string, name: string, token: string) {
    // WP-3.15d: token en el fragmento; la WebApp debe leerlo de location.hash.
    const url = `${this.frontendBaseUrl()}/signup#token=${encodeURIComponent(token)}`;

    await this.enviarConReintentos({
      from: ` <${process.env.E_MAIL}>`,
      to,
      subject: 'Restablecer Contraseña',
      html: `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Recuperar Contraseña</title>
</head>
<body style="font-family: 'Open Sans', sans-serif;">
    <table width="100%" cellpadding="0" cellspacing="0">
        <tr>
            <td align="center">
                <table width="550px" style="background-color: #FFFFFF; border-radius: 13px; box-shadow: rgba(100, 100, 111, 0.2) 0px 7px 29px 0px;" cellpadding="0" cellspacing="0">
                    <!-- Header -->
                    <tr>
                        <td  style="background-color: #1F5AA8; color: #FFFFFF; padding: 1rem; ">
                            <a href="#">
                                <img src="https://dashcamsys.s3.us-east-2.amazonaws.com/logos/DashCamPayWhite+trasparente+large.png" alt="logo" style="height: 60px;">
                            </a>
                        </td>
                    </tr>
                    <!-- Body -->
                    <tr>
                        <td  style="padding: 0 2rem; "  align="center">
                            <h5 style="color: #1F5AA8; font-size: 30px; text-align:center">
                                Restablecer Contraseña
                            </h5>
                            <p style="font-family: 'Open Sans', sans-serif; font-size: 16px; text-align: center; margin-top: -30px;">Hola, haz click en el siguiente botón para restablecer tu contraseña. Si no has solicitado una nueva contraseña, <strong>ignora este correo</strong>.</p>
                            <a href="${url}" style="font-size: 18px; padding: 0.9rem; background-color: #A6CE39; color: #FFFFFF; border-radius: 30px; text-decoration: none; display: inline-block; margin-top: 13px; ">Restablecer Contraseña</a>
                        </td>
                    </tr>
                    <!-- Divider -->
                    <tr><td  style="padding: 0 2rem; "><hr style="border: none; height: 2px; background-color: rgba(226, 226, 226, 0.589); margin-top: 25px;"></td></tr>
                    <tr>
                        <td  style="padding: 0 2rem; "><br>
                            <p style="margin: 0; font-size: 16px; font-family: 'Open Sans', sans-serif;"><strong>Nota: </strong>Recibes este correo electrónico porque has solicitado restablecer tu contraseña. Si no estas seguro/a de por qué estás recibiendo esto ignoralo.</p>
                            <p >Atentamente,</p>
                            <p style="margin-top: -10px;"><strong>Dashcam</strong></p>
                        <br>
                        </td>
                    </tr>
                    <!-- Footer -->
                    <tr>
                        <td style="background-color: #1F5AA8; color: #FFFFFF; padding: 2rem; " align="center">
                            <!-- Contenido del footer aquí -->                  
                            <h5 style="color: #FFFFFF; margin: 0; font-family: 'Open Sans', sans-serif; font-size: 13px;"><b>Gracias
                                por ser parte de nosotros.</b></h5><br>
                            <p style="margin: 0; font-size: 13px; font-family: 'Open Sans', sans-serif;">Si necesita ayuda o tiene
                                preguntas, siempre nos complace poder ayudarle. Comuníquese con nosotros enviándonos un correo
                                electrónico a ventas@mexicodashcam.com</p>
                            <p style="margin: 0; font-size: 13px; font-family: 'Open Sans', sans-serif;">Atentamente,</p>
                            <p style="margin: 0; font-size: 13px; font-family: 'Open Sans', sans-serif;">© Dashcam</p>
                            <br>
                            <p style="margin: 0; font-size: 9px; font-family: 'Open Sans', sans-serif;">Dashcam — Paseo de la Constitución #11 Int: 116B Col. Arboledas del Parque, Querétaro.
                                RFC:GSI150805UJA</p>
                            <!-- Redes sociales y más -->
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>
    `,
    });
  }
  /**
   * H-39 (remediación V3): aviso al titular cuando alguien intenta registrar
   * una cuenta con su correo. El registro responde igual que uno nuevo.
   */
  async sendRegistroExistenteEmail(to: string, name: string) {
    const safeName = escapeHtml(name);
    const url = `${this.frontendBaseUrl()}/login`;
    await this.enviarConReintentos({
      from: `<${process.env.E_MAIL}>`,
      to,
      subject: 'Intento de registro con tu correo',
      html: `
<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8"><title>Intento de registro</title></head>
<body style="font-family: 'Open Sans', sans-serif;">
  <p>Hola ${safeName},</p>
  <p>Recibimos una solicitud para crear una cuenta de DashCamPay con este
  correo, pero ya tienes una cuenta registrada.</p>
  <p>Si fuiste tú, inicia sesión en <a href="${url}">${escapeHtml(url)}</a>
  o usa la opción "Olvidé mi contraseña". Si no fuiste tú, puedes ignorar
  este mensaje: no se hizo ningún cambio en tu cuenta.</p>
</body>
</html>
    `,
    });
  }
}
