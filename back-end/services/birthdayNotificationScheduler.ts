// services/birthdayNotificationScheduler.ts
import cron from 'node-cron';
import Pet from '../models/Pet.model';
import EmailService from './emailService';
import {
  calculateAge,
  getDaysUntilNextBirthday,
  parseBirthDate,
} from '../utils/dateUtils';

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
    // Ejecutar a las 8am, 8:30am y 9am por si Fly.io pausa la máquina
    cron.schedule('0 8 * * *', this.checkBirthdays.bind(this), { timezone });
    cron.schedule('30 8 * * *', this.checkBirthdays.bind(this), { timezone });
    cron.schedule('0 9 * * *', this.checkBirthdays.bind(this), { timezone });
    console.log(
      `✅ Birthday Notification Service initialized (08:00/08:30/09:00 ${timezone})`
    );
  }

  private async checkBirthdays(): Promise<void> {
    try {
      // Usar fecha en hora Costa Rica explícitamente para evitar desfase UTC
      const nowCR = new Date(
        new Date().toLocaleString('en-US', { timeZone: 'America/Costa_Rica' })
      );
      const now = nowCR;
      const currentYear = now.getFullYear();
      console.log(`🎂 checkBirthdays ejecutado: ${now.toISOString()} (CR local)`);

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

      console.log(`🎂 Revisando cumpleaños: ${pets.length} mascota(s) elegible(s)`);

      for (const pet of pets) {
        const owner: any = (pet as any).owner;
        if (!owner?.email || !pet.birthDate) continue;

        const birthDate = parseBirthDate(pet.birthDate as string);
        if (isNaN(birthDate.getTime())) continue;

        const daysUntil = getDaysUntilNextBirthday(birthDate, now);
        console.log(`  → ${(pet as any).petName}: daysUntil=${daysUntil}`);
        if (daysUntil !== 0) continue;

        const age = calculateAge(birthDate, now);
        const sent = await this.emailService.sendPetBirthdayEmail(
          owner.email,
          {
            userName:
              owner?.profile?.name ||
              owner?.profile?.username ||
              owner?.email ||
              'Usuario',
            petName: (pet as any).petName || 'tu mascota',
            age,
          },
          'es'
        );

        if (sent) {
          await Pet.updateOne(
            { _id: (pet as any)._id },
            { $set: { birthdayEmailLastSentYear: currentYear } }
          );
          console.log(
            `🎂 Birthday email sent for ${(pet as any).petName} to ${owner.email}`
          );
        }
      }
    } catch (error) {
      console.error('❌ Error checking birthdays:', error);
    }
  }

  public async forceCheck(): Promise<void> {
    await this.checkBirthdays();
  }
}

export default BirthdayNotificationService;
