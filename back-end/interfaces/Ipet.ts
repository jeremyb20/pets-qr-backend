import { Types } from 'mongoose';

// Interfaces para los subdocumentos
export interface IPetViewCounter {
  lat: string;
  lng: string;
  dateViewed: string;
  _id?: Types.ObjectId;
}

export interface IPetStatusReport {
  lastPlaceLost: string;
  date: string;
  petStatus: string;
  descriptionLost: string;
  _id?: Types.ObjectId;
}

export interface IPetPermissions {
  showPhoneInfo: boolean;
  showEmailInfo: boolean;
  showOwnerPetName: boolean;
  showBirthDate: boolean;
  showAddressInfo: boolean;
  showAgeInfo: boolean;
  showVeterinarianContact: boolean;
  showPhoneVeterinarian: boolean;
  showHealthAndRequirements: boolean;
  showFavoriteActivities: boolean;
  showLocationInfo: boolean;
  showLocationConsent: boolean;
  showNotes: boolean;
  showBreedInfo: boolean;
  showWeightInfo: boolean;
  showGenderInfo: boolean;
  showClinicalRecord: boolean;
  showAllergies: boolean;
  showMedications: boolean;
  showEmergencyContacts: boolean;
}

export interface IEmergencyContact {
  name: string;
  relationship?: string;
  phone: string;
  email?: string;
  isPrimary?: boolean;
  _id?: Types.ObjectId;
}

// Interfaz base para notificaciones
export interface INotificationSettings {
  emailNotificationEnabled: boolean;
  lastNotificationSent: Date | null;
  notificationDaysBefore: number;
}

// Interfaz base para registros médicos
export interface IBaseMedicalRecord {
  observations: string;
  _id?: Types.ObjectId;
}

// Vacunas con notificaciones
export interface IVaccinesControl extends IBaseMedicalRecord, INotificationSettings {
  dateOfApplication: string;
  nextVaccineDate: string;
  vaccineName: string;
}

// Desparasitaciones con notificaciones
export interface IDewormingControl extends IBaseMedicalRecord, INotificationSettings {
  dateOfApplication: string;
  nextDewormingDate: string;
  dewormerName: string;
}

// Visitas médicas con notificaciones
export interface IMedicalVisits extends IBaseMedicalRecord, INotificationSettings {
  visitDate: string;
  reasonForVisit: string;
  veterinarianName: string;
}

export interface IMedicalRecord {
  vaccines: IVaccinesControl[]; // ← Array para historial de vacunas
  deworming: IDewormingControl[]; // ← Array para historial de desparasitación
  datesOfMedicalVisits: IMedicalVisits[]; // ← Array para historial de visitas médicas
}

// Interface principal del documento Pet
export interface IPet {
  owner: Types.ObjectId;
  memberPetId: string;
  petName: string;
  petFirstSurname?: string;
  petSecondSurname?: string;
  genderSelected?: string;
  breed?: string;
  weight?: string;
  petStatus: string;
  birthDate?: string;
  favoriteActivities?: string;
  healthAndRequirements?: string;
  phoneVeterinarian?: string;
  veterinarianContact?: string;
  photo?: string;
  photo_id?: string;
  address?: string;
  lat?: string;
  lng?: string;
  linkTwitter?: string;
  linkFacebook?: string;
  linkInstagram?: string;
  isDigitalIdentificationActive: boolean;
  petViewCounter: IPetViewCounter[];
  permissions: IPetPermissions;
  petStatusReport: IPetStatusReport[];
  createdAt: Date;
  updatedAt: Date;
  qrCode?: Types.ObjectId;
  phone: string;
  ownerPetName: string;
  medicalRecord?: IMedicalRecord; // ← Objeto con tres arrays
  notes: string;
  veterinaryId?: Types.ObjectId;
  registeredByUserId?: Types.ObjectId;
  emergencyContacts?: IEmergencyContact[];
  birthdayEmailEnabled?: boolean;
  birthdayEmailLastSentYear?: number | null;
  birthdayEmailAttempts?: number;
  birthdayEmailLastAttemptAt?: Date | null;
  birthdayEmailLastError?: string | null;
  _id: Types.ObjectId;
}

export interface AddPetToExistingUserRequest {
  code: string;
  userCredentials: {
    email: string;
    password: string;
  };
  petData: {
    petName: string;
    breed: string;
    genderSelected: string;
    birthDate?: string;
    weight?: string;
    favoriteActivities?: string;
    healthAndRequirements?: string;
  };
}
