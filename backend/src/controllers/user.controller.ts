import { Response, NextFunction } from 'express';
import { AuthRequest } from '../middlewares/auth.middleware';
import * as userService from '../services/user.service';
import * as loyaltyService from '../services/loyalty.service';

export async function getMe(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const user = await userService.getUserById(req.user!.userId);
    res.json(user);
  } catch (err) {
    next(err);
  }
}

export async function updateMe(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const user = await userService.updateProfile(req.user!.userId, req.body);
    res.json(user);
  } catch (err) {
    next(err);
  }
}

export async function changePassword(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const result = await userService.changePassword(req.user!.userId, req.body);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function getMyLoyalty(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const card = await loyaltyService.getCard(req.user!.userId);
    res.json(card);
  } catch (err) {
    next(err);
  }
}
