// services/birthdayNotificationScheduler.ts
import cron from 'node-cron';
import Pet from '../models/Pet.model';
import EmailService from './emailService';
import {
  calculateAge,
  getBirthdayOccurrence,
  parseBirthDate,
} from '../utils/dateUtils';

export interface BirthdayCheckOptions {
  catchUpDays?: number;
  maxAttempts?: number;
  retryDelayMs?: number;
}

export interface BirthdayCheckDetail {
  petId: string;
  petName: string;
  ownerEmail: string;
  status: 'sent' | 'failed' | 'skipped';
  daysSinceBirthday: number;
  attempts: number;
  reason?: string;
}

export interface BirthdayCheckReport {
  evaluated: number;
  sent: number;
  failed: number;
  skipped: number;
  details: BirthdayCheckDetail[];
  startedAt: string;
  finishedAt: string;
  error?: string;
}

const DEFAULT_CATCH_UP_DAYS = 7;
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAY_MS = 1500;

function boundedInteger(
  value: unknown,
  fallback: number,
  min: number,
  max: number
): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class BirthdayNotificationService {
  private emailService: EmailService;
  private static instance: BirthdayNotificationService;

  private constructor() {
    this.emailService = EmailService.getInstance();
    this.init();
  }

  public static getInstance(): BirthdayNotificationService {
    if (!BirthdayNotificationService.instance) {
      BirthdayNotificationService.instance =
        new BirthdayNotificationService();
    }
    return BirthdayNotificationService.instance;
  }

  private init(): void {
    const timezone = process.env.TZ || 'America/Costa_Rica';
    cron.schedule(
      '0 8 * * *',
      () => {
        void this.checkBirthdays();
      },
      { timezone, noOverlap: true }
    );
    console.log(
      `✅ Birthday Notification Service initialized (08:00 ${timezone})`
    );
  }

  private async sendWithRetry(
    to: string,
    context: { userName: string; petName: string; age: number },
    maxAttempts: number,
    retryDelayMs: number
  ): Promise<{ sent: boolean; attempts: number }> {
    let attempts = 0;

    while (attempts < maxAttempts) {
      attempts += 1;
      const sent = await this.emailService.sendPetBirthdayEmail(
        to,
        context,
        'es'
      );

      if (sent) {
        return { sent: true, attempts };
      }

      if (attempts < maxAttempts && retryDelayMs > 0) {
        await delay(retryDelayMs);
      }
    }

    return { sent: false, attempts };
  }

  public async checkBirthdays(
    options: BirthdayCheckOptions = {}
  ): Promise<BirthdayCheckReport> {
    const startedAt = new Date();
    const report: BirthdayCheckReport = {
      evaluated: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
      details: [],
      startedAt: startedAt.toISOString(),
      finishedAt: startedAt.toISOString(),
    };

    try {
      const catchUpDays = boundedInteger(
        options.catchUpDays ?? process.env.BIRTHDAY_CATCH_UP_DAYS,
        DEFAULT_CATCH_UP_DAYS,
        0,
        365
      );
      const maxAttempts = boundedInteger(
        options.maxAttempts ?? process.env.BIRTHDAY_MAX_ATTEMPTS,
        DEFAULT_MAX_ATTEMPTS,
        1,
        10
      );
      const retryDelayMs = boundedInteger(
        options.retryDelayMs ?? process.env.BIRTHDAY_RETRY_DELAY_MS,
        DEFAULT_RETRY_DELAY_MS,
        0,
        30000
      );

      const now = new Date();
      const currentYear = now.getFullYear();

      const pets = await Pet.find({
        birthdayEmailEnabled: true,
        birthDate: { $exists: true, $nin: [null, ''] },
        $or: [
          { birthdayEmailLastSentYear: null },
          { birthdayEmailLastSentYear: { $ne: currentYear } },
        ],
      })
        .populate('owner')
        .lean();

      report.evaluated = pets.length;
      console.log(
        `🎂 Revisando cumpleaños: ${pets.length} mascota(s) elegible(s) (catch-up ${catchUpDays} día(s))`
      );

      for (const pet of pets) {
        const owner: any = (pet as any).owner;
        const petId = String((pet as any)._id);
        const petName = (pet as any).petName || 'tu mascota';
        const ownerEmail = owner?.email || '';

        if (!ownerEmail || !pet.birthDate) {
          report.skipped += 1;
          report.details.push({
            petId,
            petName,
            ownerEmail,
            status: 'skipped',
            daysSinceBirthday: -1,
            attempts: 0,
            reason: 'Sin correo del dueño o sin fecha de nacimiento',
          });
          continue;
        }

        const birthDate = parseBirthDate(pet.birthDate as string);
        if (isNaN(birthDate.getTime())) {
          report.skipped += 1;
          report.details.push({
            petId,
            petName,
            ownerEmail,
            status: 'skipped',
            daysSinceBirthday: -1,
            attempts: 0,
            reason: 'Fecha de nacimiento inválida',
          });
          continue;
        }

        const { date: occurrence, daysSince } = getBirthdayOccurrence(
          birthDate,
          now
        );

        if (
          occurrence.getFullYear() !== currentYear ||
          daysSince > catchUpDays
        ) {
          report.skipped += 1;
          report.details.push({
            petId,
            petName,
            ownerEmail,
            status: 'skipped',
            daysSinceBirthday: daysSince,
            attempts: 0,
            reason: 'Fuera de la ventana de cumpleaños/catch-up',
          });
          continue;
        }

        const age = calculateAge(birthDate, now);
        const userName =
          owner?.profile?.name ||
          owner?.profile?.username ||
          ownerEmail ||
          'Usuario';

        const { sent, attempts } = await this.sendWithRetry(
          ownerEmail,
          { userName, petName, age },
          maxAttempts,
          retryDelayMs
        );

        if (sent) {
          await Pet.updateOne(
            {
              _id: (pet as any)._id,
              birthdayEmailLastSentYear: { $ne: currentYear },
            },
            {
              $set: {
                birthdayEmailLastSentYear: currentYear,
                birthdayEmailAttempts: 0,
                birthdayEmailLastAttemptAt: new Date(),
                birthdayEmailLastError: null,
              },
            }
          );
          report.sent += 1;
          report.details.push({
            petId,
            petName,
            ownerEmail,
            status: 'sent',
            daysSinceBirthday: daysSince,
            attempts,
          });
          console.log(
            `🎂 Birthday email sent for ${petName} to ${ownerEmail} (intento ${attempts})`
          );
        } else {
          await Pet.updateOne(
            { _id: (pet as any)._id },
            {
              $set: {
                birthdayEmailAttempts:
                  ((pet as any).birthdayEmailAttempts ?? 0) + attempts,
                birthdayEmailLastAttemptAt: new Date(),
                birthdayEmailLastError: `Falló tras ${attempts} intento(s)`,
              },
            }
          );
          report.failed += 1;
          report.details.push({
            petId,
            petName,
            ownerEmail,
            status: 'failed',
            daysSinceBirthday: daysSince,
            attempts,
            reason: `No se pudo enviar tras ${attempts} intento(s)`,
          });
          console.error(
            `❌ No se pudo enviar el correo de cumpleaños de ${petName} a ${ownerEmail} tras ${attempts} intento(s)`
          );
        }
      }
    } catch (error) {
      report.error = error instanceof Error ? error.message : String(error);
      console.error('❌ Error checking birthdays:', error);
    } finally {
      report.finishedAt = new Date().toISOString();
    }

    return report;
  }

  public async forceCheck(
    options?: BirthdayCheckOptions
  ): Promise<BirthdayCheckReport> {
    return this.checkBirthdays(options);
  }
}

export default BirthdayNotificationService;
