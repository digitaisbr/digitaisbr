import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { UsuarioAutenticado } from '../decorators/current-user.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const { user } = context.switchToHttp().getRequest<{ user?: UsuarioAutenticado }>();
    // rota sem papel é da plataforma (administração e associado). O cliente das
    // lojas se cadastra sozinho: só entra onde @Roles o cita
    if (!required?.length && user?.role !== Role.CLIENTE) return true;
    if (!user || !required?.includes(user.role)) {
      throw new ForbiddenException('Acesso restrito: permissão insuficiente para esta operação.');
    }
    return true;
  }
}
