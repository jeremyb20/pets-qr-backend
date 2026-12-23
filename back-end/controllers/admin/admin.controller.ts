import { Request, Response, NextFunction } from 'express';
import { deleteImage, uploadImageFromBuffer } from '../../services/r2';
import User from '../../models/User.model';
import Pet, { DefaultPermissions } from '../../models/Pet.model';
import { cacheService } from '../../config/redis';
import 'dotenv/config';
import {
  ApiResponse,
  ErrorResponse,
  UserFilters,
  UserQueryParams,
} from '../../types/response.type';
import { AdminController } from '../../types/admin.types';
import { FlattenMaps } from 'mongoose';
import { IUser } from '../../interfaces/IUser';
import { IPet } from '../../interfaces/Ipet';
import FeedbackModel from '../../models/Feedback.model';
import { normalizeRole } from '../../middlewares/authMiddleware';
import BirthdayNotificationService from '../../services/birthdayNotificationScheduler';

// Interfaces para los tipos
const adminCtl: AdminController = {
  getAllUsersLegacy: async (_req: Request, res: Response): Promise<void> => {
    const users = await User.find();
    if (users.length == 0) {
      res.send({
        success: false,
        message: 'An error occurred in the process.',
      });
    } else {
      const object: any[] = [];
      users.forEach((item: any) => {
        if (!item.isActivated) {
          const newPetObject: IPet[] = [];
          if (item.newPetProfile.length > 0) {
            item.newPetProfile.forEach((element: any) => {
              const pet: any = {
                _id: item._id,
                idParental: element._id,
                petName: element.petName,
                email: element.email,
                phone: element.phone,
                photo: element.photo,
                age: element.age,
                birthDate: element.birthDate,
                ownerPetName: element.ownerPetName,
                petStatus: element.petStatus,
                petViewCounter: element.petViewCounter,
                photo_id: element.photo_id,
                isDigitalIdentificationActive:
                  element.isDigitalIdentificationActive ? true : false,
              };
              newPetObject.push(pet);
            });
          }

          const test = {
            id: item._id,
            email: item.email,
            petStatus: item.petStatus,
            updatedAt: item.updatedAt,
            createdAt: item.createdAt,
            userState: item.userState,
            newPetProfile: newPetObject.length > 0 ? newPetObject : null,
          };
          object.push(test);
        }
      });
      res.status(200).send({ success: true, payload: object });
    }
  },

  getAllRegisteredUsers: async (req: Request, res: Response): Promise<void> => {
    try {
      const {
        page = '1',
        limit = '10',
        search = '',
        status = '',
        startDate = '',
        endDate = '',
      } = req.query as UserQueryParams;

      const pageNum = parseInt(page, 10);
      const limitNum = parseInt(limit, 10);
      const skip = (pageNum - 1) * limitNum;

      let filter: UserFilters = { isActivated: false };

      // Búsqueda por email
      if (search) {
        filter.$or = [
          { email: { $regex: search, $options: 'i' } },
          { memberId: { $regex: search, $options: 'i' } },
        ];
      }

      // Filtro por status
      if (status && status !== 'all') {
        filter.userStatus = Number(status);
      }

      // Filtro por fecha
      if (startDate || endDate) {
        filter.createdAt = {};
        if (startDate) {
          filter.createdAt.$gte = new Date(startDate);
        }
        if (endDate) {
          filter.createdAt.$lte = new Date(endDate);
        }
      }

      // Cache key (comentado por ahora)
      // const cacheKey = `users:page:${pageNum}:limit:${limitNum}:search:${search}:status:${status}:startDate:${startDate}:endDate:${endDate}`;

      const startTime = Date.now();

      const [totalUsers, users] = await Promise.all([
        User.countDocuments(filter),
        User.find(filter)
          .select(
            '_id email userStatus role createdAt updatedAt pets profile memberId'
          )
          .populate({
            path: 'pets',
            select:
              'petName memberPetId phone photo birthDate ownerPetName petStatus petStatusReport petViewCounter photo_id isDigitalIdentificationActive permissions weight genderSelected breed favoriteActivities healthAndRequirements address phoneVeterinarian veterinarianContact createdAt updatedAt',
          })
          .skip(skip)
          .limit(limitNum)
          .sort({ createdAt: -1 })
          .lean(),
      ]);

      const dbQueryTime = Date.now() - startTime;
      console.log(`📊 MongoDB query took: ${dbQueryTime}ms`);

      const payload = users.map((item) => {
        const petsArray: IPet[] = [];

        if (item.pets && item.pets.length > 0) {
          item.pets.forEach((pet: any) => {
            const petProfile = {
              _id: pet._id,
              owner: item._id,
              petName: pet.petName,
              memberPetId: pet.memberPetId,
              phone: pet.phone,
              photo: pet.photo,
              age: pet.age,
              birthDate: pet.birthDate,
              ownerPetName: pet.ownerPetName,
              petStatus: pet.petStatus,
              petViewCounter: pet.petViewCounter,
              photo_id: pet.photo_id,
              isDigitalIdentificationActive:
                !!pet.isDigitalIdentificationActive,
              permissions: pet.permissions,
              petStatusReport: pet.petStatusReport,
              createdAt: pet.createdAt,
              updatedAt: pet.updatedAt,
              weight: pet.weight || null,
              genderSelected: pet.genderSelected || null,
              breed: pet.breed || null,
              favoriteActivities: pet.favoriteActivities || null,
              healthAndRequirements: pet.healthAndRequirements || null,
              address: pet.address || null,
              phoneVeterinarian: pet.phoneVeterinarian || null,
              veterinarianContact: pet.veterinarianContact || null,
            };
            petsArray.push(petProfile as unknown as IPet);
          });
        }

        return {
          id: item._id,
          email: item.email,
          memberId: item.memberId,
          updatedAt: item.updatedAt,
          createdAt: item.createdAt,
          userStatus: item.userStatus,
          profile: item.profile,
          role: item.role,
          pets: petsArray.length > 0 ? petsArray : null,
        };
      });

      const response: ApiResponse<typeof payload> = {
        success: true,
        payload,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total: totalUsers,
          pages: Math.ceil(totalUsers / limitNum),
        },
      };

      // Cache (comentado por ahora)
      // await cacheService.setex(cacheKey, 300, response);

      const totalTime = Date.now() - startTime;
      console.log(
        `✅ Request completed in ${totalTime}ms (DB: ${dbQueryTime}ms)`
      );

      res.status(200).json(response);
    } catch (error) {
      console.error('❌ Error fetching users:', error);

      // Usando next para manejo centralizado de errores

      // O si prefieres manejar directamente:
      const errorResponse: ErrorResponse = {
        success: false,
        message: 'An error occurred while fetching users.',
        error: process.env.NODE_ENV === 'development' ? error : undefined,
      };
      res.status(500).json(errorResponse);
    }
  },

  updateUserById: async (
    req: Request,
    res: Response,
    next?: NextFunction
  ): Promise<void> => {
    const {
      id,
      email,
      name,
      phone,
      address,
      country,
      userStatus,
      role,
      pets,
      // Nuevos campos para configuration
      configuration,
      profile,
    } = req.body;

    try {
      const normalizedRole = normalizeRole(role);

      // Construir el objeto de actualización
      const updateData: any = {
        email,
        userStatus,
        ...(normalizedRole && { role: normalizedRole }),
        pets,
        updatedAt: new Date(),
      };

      // Si se envían datos de profile, actualizarlos
      if (profile) {
        updateData.profile = profile;
      } else {
        // Actualizar campos individuales de profile si se envían por separado
        const profileUpdates: any = {};
        if (name !== undefined) profileUpdates.name = name;
        if (phone !== undefined) profileUpdates.phone = phone;
        if (address !== undefined) profileUpdates.address = address;
        if (country !== undefined) profileUpdates.country = country;

        if (Object.keys(profileUpdates).length > 0) {
          updateData.$set = {
            ...updateData.$set,
            ...Object.fromEntries(
              Object.entries(profileUpdates).map(([key, value]) => [
                `profile.${key}`,
                value,
              ])
            ),
          };
        }
      }

      // Si se envían datos de configuration, actualizarlos
      if (configuration) {
        updateData.configuration = configuration;
      }

      await User.findByIdAndUpdate(id, updateData);

      res.status(200).send({
        message: 'The information was updated correctly',
        success: true,
      });
    } catch (error) {
      const errorResponse: ErrorResponse = {
        success: false,
        message: 'An error occurred while updating user.',
        error: process.env.NODE_ENV === 'development' ? error : undefined,
      };
      res.status(500).json(errorResponse);
    }
  },

  getNewCodes: async (req: Request, res: Response): Promise<void> => {
    const users = await User.find();
    if (users.length == 0) {
      res
        .status(200)
        .send({ success: false, message: 'An error occurred in the process.' });
    } else {
      const object: any[] = [];
      users.forEach((item: any) => {
        if (item.isActivated) {
          if (item.hostName == req.headers.referer) {
            const host = item.hostName ? item.hostName : req.headers.referer;
            const code = {
              id: item._id,
              randomCode: item.randomCode,
              isActivated: item.isActivated,
              stateActivation: item.stateActivation,
              updatedAt: item.updatedAt,
              link: host + 'myPetCode/' + item._id + '/' + 0,
            };
            object.push(code);
          }
        }
      });
      res.status(200).send({ success: true, payload: object });
    }
  },

  deleteUserById: async (req: Request, res: Response): Promise<void> => {
    const photo = await User.findByIdAndDelete(req.query.id);
    if (photo && (photo as any).image_id) {
      await deleteImage((photo as any).image_id);
    }

    res.send({
      success: true,
      message: 'The information was updated correctly',
    });
  },

  // editUser: async (
  //   req: Request,
  //   res: Response,
  //   next?: NextFunction
  // ): Promise<void> => {
  //   const {
  //     petName,
  //     email,
  //     phone,
  //     age,
  //     birthDate,
  //     ownerPetName,
  //     petStatus,
  //     userState,
  //     isDigitalIdentificationActive,
  //   } = req.body;
  //   try {
  //     await User.findByIdAndUpdate(req.body.id, {
  //       petName,
  //       email,
  //       phone,
  //       age,
  //       birthDate,
  //       ownerPetName,
  //       petStatus,
  //       userState,
  //       isDigitalIdentificationActive,
  //     });
  //     res.send({ message: 'The information was updated correctly', success: true });
  //   } catch (err) {
  //     res.json({ success: false, message: 'An error occurred in the process.' });
  //     if (next) next(err);
  //   }
  // },

  editUserSecondLevel: async (req: Request, res: Response): Promise<void> => {
    const { isDigitalIdentificationActive } = req.body;
    try {
      if (req.body.idSecond === 0) {
        await User.findByIdAndUpdate(req.body._id, {
          isDigitalIdentificationActive,
        });
      } else {
        await User.findOneAndUpdate(
          { _id: req.body._id, 'newPetProfile._id': req.body.idParental },
          {
            $set: {
              'newPetProfile.$.isDigitalIdentificationActive':
                isDigitalIdentificationActive,
            },
          }
        );
      }
      res.send({
        message: 'The information was updated correctly',
        success: true,
      });
    } catch (error) {
      res.json({
        success: false,
        message: 'An error occurred in the process.',
        error: JSON.parse(JSON.stringify(error)),
      });
    }
  },

  deletePetByIdForAdmin: async (
    req: Request,
    res: Response,
    next?: NextFunction
  ): Promise<void> => {
    try {
      await User.findByIdAndUpdate(req.body.idPrimary, {
        $pull: { newPetProfile: { _id: req.body.idSecond } },
      }).then(async function (data) {
        if (req.body.photo_id) {
          await deleteImage(req.body.photo_id);
        }

        res.json({ success: true, message: 'Delete successfull.' });
      });
    } catch (error) {
      res.json({
        success: false,
        message: 'An error occurred in the process.',
        error: JSON.parse(JSON.stringify(error)),
      });
    }
  },

  createNewCode: async (
    req: Request,
    res: Response,
    next?: NextFunction
  ): Promise<void> => {
    try {
      const myUser = await User.findOne({ randomCode: req.body.randomCode });

      if (myUser) {
        res.json({
          success: false,
          message: 'An error occurred in the process.',
        });
      } else {
        let newPet = new User({
          randomCode: req.body.randomCode,
          isActivated: req.body.isActivated,
          stateActivation: req.body.stateActivation,
          hostName: req.headers.referer,
        });

        (User as any).addNewCode(newPet, async (user: any, done: any) => {
          try {
            res.json({
              success: true,
              message: 'The process was successfully completed.',
            });
          } catch (err) {
            res.json({
              success: false,
              message: 'An error occurred in the process.',
            });
            if (next) next(err);
          }
        });
      }
    } catch (error) {
      res.json({
        success: false,
        message: 'An error occurred in the process.',
      });
    }
  },

  updateStateActivationCode: async (
    req: Request,
    res: Response,
    next?: NextFunction
  ): Promise<void> => {
    const { stateActivation } = req.body;
    try {
      await User.findByIdAndUpdate(req.body.id, {
        stateActivation,
        hostName: req.headers.referer,
      });
      res.send({
        message: 'The information was updated correctly',
        success: true,
      });
    } catch (err) {
      res.json({
        success: false,
        message: 'An error occurred in the process.',
      });
      if (next) next(err);
    }
  },

  getLocationAllPets: async (
    req: Request,
    res: Response,
    next?: NextFunction
  ): Promise<void> => {
    try {
      const pets = await User.find({});
      const object: any[] = [];
      pets.forEach((item: any) => {
        if (!item.isActivated) {
          if (item.newPetProfile.length > 0) {
            item.newPetProfile.forEach((element: any) => {
              const pet = {
                _id: element._id,
                idPrimary: item._id,
                petName: element.petName,
                email: element.email,
                lat: element.lat,
                lng: element.lng,
                photo: element.photo,
                showPanel: true,
                petStatus: element.petStatus,
              };
              object.push(pet);
            });
          }
        }
      });
      res.json(object);
    } catch (error) {
      res.json({ success: false, message: error });
      if (next) next();
    }
  },

  updateFirstProfile: async (
    req: Request,
    res: Response,
    next?: NextFunction
  ): Promise<void> => {
    const {
      address,
      age,
      birthDate,
      country,
      email,
      favoriteActivities,
      genderSelected,
      healthAndRequirements,
      isDigitalIdentificationActive,
      lat,
      lng,
      ownerPetName,
      petName,
      petStatus,
      petStatusReport,
      phone,
      phoneVeterinarian,
      photo,
      photo_id,
      breed,
      userState,
      veterinarianContact,
      weight,
    } = req.body;

    const permissions = {
      showPhoneInfo: true,
      showEmailInfo: true,
      showLinkTwitter: true,
      showLinkFacebook: true,
      showLinkInstagram: true,
      showOwnerPetName: true,
      showBirthDate: true,
      showAddressInfo: true,
      showAgeInfo: true,
      showVeterinarianContact: true,
      showPhoneVeterinarian: true,
      showHealthAndRequirements: true,
      showFavoriteActivities: true,
      showLocationInfo: true,
    };
    const newPet = {
      address,
      age,
      birthDate,
      country,
      email,
      favoriteActivities,
      genderSelected,
      healthAndRequirements,
      isDigitalIdentificationActive,
      lat,
      lng,
      ownerPetName,
      permissions: permissions,
      petName,
      petStatus,
      petStatusReport,
      phone,
      phoneVeterinarian,
      photo,
      photo_id,
      breed,
      userState,
      veterinarianContact,
      weight,
    };

    try {
      await User.findByIdAndUpdate(
        req.body.id,
        { $push: { newPetProfile: newPet } },
        { returnDocument: 'after' }
      ).then(async function (data) {
        res.json({
          success: true,
          message: 'Your pet has been updated successfully.',
        });
      });
    } catch (error) {
      res.json({
        success: false,
        message: 'An error occurred in the process.',
        error: JSON.parse(JSON.stringify(error)),
      });
    }
  },

  updateLocationPet: async (req: Request, res: Response): Promise<void> => {
    try {
      await User.findOneAndUpdate(
        { _id: req.body.idPrimary, 'newPetProfile._id': req.body.idSecondary },
        {
          $set: {
            'newPetProfile.$.lat': req.body.lat,
            'newPetProfile.$.lng': req.body.lng,
          },
        }
      );
      res.send({
        message: 'The information was updated correctly',
        success: true,
      });
    } catch (error) {
      res.json({
        success: false,
        message: 'An error occurred in the process.',
        error: JSON.parse(JSON.stringify(error)),
      });
    }
  },

  sortNewPetProfile: async (req: Request, res: Response): Promise<void> => {
    try {
      await User.findByIdAndUpdate(req.body._id, req.body);
      res.send({
        message: 'The information was updated correctly',
        success: true,
      });
    } catch (error) {
      res.json({
        success: false,
        message: 'An error occurred in the process.',
        error: JSON.parse(JSON.stringify(error)),
      });
    }
  },

  getUserStats: async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const currentYear = new Date().getFullYear();
      const lastYear = currentYear - 1;

      const results = await User.aggregate([
        {
          $match: {
            createdAt: {
              $gte: new Date(lastYear, 0, 1), // Desde enero del año pasado
            },
          },
        },
        {
          $facet: {
            totalCount: [{ $count: 'total' }],

            byType: [
              {
                $group: {
                  _id: '$role',
                  count: { $sum: 1 },
                },
              },
              {
                $sort: { count: -1 },
              },
            ],

            byStatus: [
              {
                $group: {
                  _id: '$status',
                  count: { $sum: 1 },
                },
              },
            ],

            // Cambia esto también:
            byMonth: [
              {
                $group: {
                  _id: {
                    year: { $year: '$createdAt' },
                    month: { $month: '$createdAt' },
                  },
                  count: { $sum: 1 },
                },
              },
              {
                $match: {
                  $or: [{ '_id.year': currentYear }, { '_id.year': lastYear }],
                },
              },
              {
                $sort: { '_id.year': 1, '_id.month': 1 },
              },
            ],
          },
        },
      ]);

      const totalUsers = results[0].totalCount[0]?.total || 0;
      const byType = results[0].byType || [];
      const byStatus = results[0].byStatus || [];
      const byMonth = results[0].byMonth || [];

      res.json({
        success: true,
        payload: {
          totalUsers,
          byType,
          byStatus,
          byMonth,
          date: new Date().toISOString(),
        },
      });
    } catch (error) {
      console.error('Error obteniendo estadísticas de usuarios:', error);
      res.status(500).json({
        success: false,
        message: 'Internal server error, please try again later.',
        code: 'INTERNAL_ERROR',
        error: (error as Error).message,
      });
    }
  },
  getUserGrowth: async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const today = new Date();
      const lastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);

      const [totalUsers, newThisMonth, newLastMonth] = await Promise.all([
        User.countDocuments(),
        User.countDocuments({ createdAt: { $gte: startOfMonth } }),
        User.countDocuments({
          createdAt: {
            $gte: lastMonth,
            $lt: startOfMonth,
          },
        }),
      ]);

      const monthlyGrowth =
        newLastMonth > 0
          ? (((newThisMonth - newLastMonth) / newLastMonth) * 100).toFixed(1)
          : newThisMonth > 0
            ? '100.0'
            : '0.0';

      res.json({
        success: true,
        payload: {
          total: totalUsers,
          newThisMonth,
          monthlyGrowth: parseFloat(monthlyGrowth),
        },
      });
    } catch (error) {
      console.error('Error obteniendo crecimiento de usuarios:', error);
      res.status(500).json({
        success: false,
        message: 'Internal server error, please try again later.',
        code: 'INTERNAL_ERROR',
        error: (error as Error).message,
      });
    }
  },
  getPetStats: async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const currentYear = new Date().getFullYear();
      const lastYear = currentYear - 1;

      const results = await Pet.aggregate([
        {
          $match: {
            createdAt: {
              $gte: new Date(lastYear, 0, 1), // Desde enero del año pasado
            },
          },
        },
        {
          $facet: {
            // Total de mascotas
            totalCount: [{ $count: 'total' }],

            // Mascotas por tipo/especie
            bySpecies: [
              {
                $group: {
                  _id: '$species',
                  count: { $sum: 1 },
                },
              },
              {
                $sort: { count: -1 },
              },
            ],

            // Mascotas por tamaño
            bySize: [
              {
                $match: { size: { $exists: true, $ne: null } },
              },
              {
                $group: {
                  _id: '$size',
                  count: { $sum: 1 },
                },
              },
            ],

            // Mascotas por estado (salud)
            byHealthStatus: [
              {
                $match: { healthStatus: { $exists: true, $ne: null } },
              },
              {
                $group: {
                  _id: '$healthStatus',
                  count: { $sum: 1 },
                },
              },
            ],

            // Registros por mes de los últimos 2 años
            byMonth: [
              {
                $group: {
                  _id: {
                    year: { $year: '$createdAt' },
                    month: { $month: '$createdAt' },
                  },
                  count: { $sum: 1 },
                },
              },
              {
                $match: {
                  $or: [{ '_id.year': currentYear }, { '_id.year': lastYear }],
                },
              },
              {
                $sort: { '_id.year': 1, '_id.month': 1 },
              },
            ],
          },
        },
      ]);

      const totalPets = results[0].totalCount[0]?.total || 0;
      const bySpecies = results[0].bySpecies || [];
      const bySize = results[0].bySize || [];
      const byHealthStatus = results[0].byHealthStatus || [];
      const byMonth = results[0].byMonth || [];

      res.json({
        success: true,
        payload: {
          totalPets,
          bySpecies,
          bySize,
          byHealthStatus,
          byMonth,
          date: new Date().toISOString(),
        },
      });
    } catch (error) {
      console.error('Error obteniendo estadísticas de mascotas:', error);
      res.status(500).json({
        success: false,
        message: 'Internal server error, please try again later.',
        code: 'INTERNAL_ERROR',
        error: (error as Error).message,
      });
    }
  },
  getPetGrowth: async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const today = new Date();
      const lastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);

      const [totalPets, newThisMonth, newLastMonth] = await Promise.all([
        Pet.countDocuments(),
        Pet.countDocuments({ createdAt: { $gte: startOfMonth } }),
        Pet.countDocuments({
          createdAt: {
            $gte: lastMonth,
            $lt: startOfMonth,
          },
        }),
      ]);

      const monthlyGrowth =
        newLastMonth > 0
          ? (((newThisMonth - newLastMonth) / newLastMonth) * 100).toFixed(1)
          : newThisMonth > 0
            ? '100.0'
            : '0.0';

      res.json({
        success: true,
        payload: {
          total: totalPets,
          newThisMonth,
          monthlyGrowth: parseFloat(monthlyGrowth),
        },
      });
    } catch (error) {
      console.error('Error obteniendo crecimiento de mascotas:', error);
      res.status(500).json({
        success: false,
        message: 'Internal server error, please try again later.',
        code: 'INTERNAL_ERROR',
        error: (error as Error).message,
      });
    }
  },

  /**
   * Obtener todos los feedbacks con filtros y paginación
   */
  getAllFeedback: async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const {
        type,
        status,
        priority,
        category,
        rating,
        search,
        startDate,
        endDate,
        page = 1,
        limit = 20,
        sortBy = 'createdAt',
        sortOrder = 'desc',
      } = req.query;

      // Construir filtros
      const filters: any = {};

      // Filtros exactos
      if (type) filters.type = type;
      if (status) filters.status = status;
      if (priority) filters.priority = priority;
      if (category) filters.category = category;

      // Filtro por rating (para general_feedback)
      if (rating) {
        filters.rating = Number(rating);
      }

      // Búsqueda por texto en title, description, reason o comments
      if (search) {
        filters.$or = [
          { title: { $regex: search, $options: 'i' } },
          { description: { $regex: search, $options: 'i' } },
          { reason: { $regex: search, $options: 'i' } },
          { comments: { $regex: search, $options: 'i' } },
        ];
      }

      // Filtro por rango de fechas
      if (startDate || endDate) {
        filters.createdAt = {};
        if (startDate) filters.createdAt.$gte = new Date(startDate as string);
        if (endDate) filters.createdAt.$lte = new Date(endDate as string);
      }

      // Calcular paginación
      const skip = (Number(page) - 1) * Number(limit);
      const sortOptions: any = {};
      sortOptions[sortBy as string] = sortOrder === 'desc' ? -1 : 1;

      // Obtener feedbacks
      const [feedbacks, total] = await Promise.all([
        FeedbackModel.find(filters)
          .sort(sortOptions)
          .skip(skip)
          .limit(Number(limit))
          .lean(),
        FeedbackModel.countDocuments(filters),
      ]);

      // Calcular estadísticas adicionales
      const stats = await FeedbackModel.aggregate([
        { $match: filters },
        {
          $group: {
            _id: null,
            averageRating: { $avg: '$rating' },
            totalRating: {
              $sum: { $cond: [{ $ifNull: ['$rating', false] }, 1, 0] },
            },
            feedbacksWithRating: {
              $sum: { $cond: [{ $ne: ['$rating', null] }, 1, 0] },
            },
          },
        },
      ]);

      res.status(200).json({
        success: true,
        // payload: {
        //   feedbacks,
        //   stats:
        //     stats.length > 0
        //       ? {
        //           averageRating:
        //             Math.round(stats[0].averageRating * 10) / 10 || 0,
        //           totalRating: stats[0].totalRating || 0,
        //           feedbacksWithRating: stats[0].feedbacksWithRating || 0,
        //         }
        //       : {
        //           averageRating: 0,
        //           totalRating: 0,
        //           feedbacksWithRating: 0,
        //         },
        // },
        payload: feedbacks,
        stats:
          stats.length > 0
            ? {
                averageRating:
                  Math.round(stats[0].averageRating * 10) / 10 || 0,
                totalRating: stats[0].totalRating || 0,
                feedbacksWithRating: stats[0].feedbacksWithRating || 0,
              }
            : {
                averageRating: 0,
                totalRating: 0,
                feedbacksWithRating: 0,
              },
        pagination: {
          page: Number(page),
          limit: Number(limit),
          total,
          pages: Math.ceil(total / Number(limit)),
        },
      });
    } catch (error) {
      console.error('Error fetching feedbacks:', error);
      res.status(500).json({
        success: false,
        message: 'Error fetching feedbacks',
      });
    }
  },

  forceBirthdayCheck: async (_req: Request, res: Response): Promise<void> => {
    try {
      await BirthdayNotificationService.getInstance().forceCheck();
      res.status(200).json({
        success: true,
        message: 'Birthday reminder check completed',
      });
    } catch (error) {
      console.error('Error forcing birthday check:', error);
      res.status(500).json({
        success: false,
        message: 'Error forcing birthday check',
      });
    }
  },

  addPetForAdmin: async (req: Request, res: Response): Promise<void> => {
    try {
      const { petData, userId } = req.body;

      if (!petData || !userId) {
        res
          .status(400)
          .json({ success: false, message: 'petData and userId are required' });
        return;
      }

      const parsedPetData =
        typeof petData === 'string' ? JSON.parse(petData) : petData;

      if (
        !parsedPetData.petName ||
        !parsedPetData.breed ||
        !parsedPetData.genderSelected
      ) {
        res
          .status(400)
          .json({
            success: false,
            message: 'petName, breed and genderSelected are required',
          });
        return;
      }

      const existingUser = await User.findById(userId);
      if (!existingUser) {
        res.status(404).json({ success: false, message: 'User not found' });
        return;
      }

      const generateMemberId = async (): Promise<string> => {
        let memberId: string;
        let isUnique = false;
        let attempts = 0;
        while (!isUnique && attempts < 100) {
          memberId = Math.floor(100000 + Math.random() * 900000).toString();
          const existing = await Pet.findOne({ memberPetId: memberId });
          if (!existing) isUnique = true;
          attempts++;
        }
        if (!isUnique) throw new Error('Could not generate unique memberPetId');
        return memberId!;
      };

      const memberPetId = await generateMemberId();

      let petPhotoUrl = null;
      let petPhotoId = null;
      if (req.file) {
        try {
          const result = await uploadImageFromBuffer(req.file.buffer, {
            folder: 'mascotas_cr',
          });
          petPhotoUrl = result.imageUrl;
          petPhotoId = result.imageId;
        } catch (uploadError) {
          console.error('Error uploading pet photo:', uploadError);
        }
      }

      const newPet = new Pet({
        owner: existingUser._id,
        memberPetId,
        petName: parsedPetData.petName,
        breed: parsedPetData.breed,
        genderSelected: parsedPetData.genderSelected,
        birthDate: parsedPetData.birthDate || null,
        weight: parsedPetData.weight || null,
        favoriteActivities: parsedPetData.favoriteActivities || null,
        healthAndRequirements: parsedPetData.healthAndRequirements || null,
        phone: existingUser.profile?.phone,
        ownerPetName: existingUser.profile?.name,
        petStatus: 'active',
        ...(petPhotoUrl && { photo: petPhotoUrl, photo_id: petPhotoId }),
        permissions: DefaultPermissions,
        medicalRecord: {
          vaccines: [],
          deworming: [],
          datesOfMedicalVisits: [],
        },
      });

      const savedPet = await newPet.save();
      existingUser.pets.push(savedPet._id);
      await existingUser.save();

      res.status(201).json({
        success: true,
        message: 'Pet added successfully',
        payload: { petId: savedPet._id, memberPetId },
      });
    } catch (error) {
      console.error('Error in addPetForAdmin:', error);
      res
        .status(500)
        .json({
          success: false,
          message: 'An error occurred while adding the pet',
        });
    }
  },
};

export default adminCtl;
