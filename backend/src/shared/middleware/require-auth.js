import { User } from '../../modules/administration/model.js';
import { AppError } from '../errors/app-error.js';

export async function requireAuth(request, response, next) {
  try {
    const userId = request.session?.userId;
    if (!userId) {
      throw new AppError('UNAUTHENTICATED', 'Authentication is required', 401);
    }
    const user = await User.findById(userId);
    if (!user || user.status !== 'active') {
      request.session.destroy(() => {});
      throw new AppError('UNAUTHENTICATED', 'This session is no longer valid', 401);
    }
    request.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
}
