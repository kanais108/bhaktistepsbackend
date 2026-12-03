import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { AccessScopeService } from './access-scope.service';

describe('Circle Leader read scope', () => {
  let db: any;
  let service: AccessScopeService;
  beforeEach(() => {
    db = { user: { findUnique: jest.fn(), findMany: jest.fn().mockResolvedValue([]) } };
    service = new AccessScopeService(db);
  });
  it('allows an active Circle Leader without a tree to view all data but not manage everyone', async () => {
    db.user.findUnique.mockResolvedValue({ id: 'circle', role: UserRole.CIRCLE_LEADER, treeId: null, isActive: true });
    expect((await service.getReadableScope('circle')).accessibleUserIds).toBeNull();
    expect((await service.getScopedUserIdsAndTree('circle')).accessibleUserIds).toEqual(['circle']);
  });
  it('preserves the existing scope for a Devotee or Servant Leader', async () => {
    for (const role of [UserRole.DEVOTEE, UserRole.SERVANT_LEADER]) {
      db.user.findUnique.mockResolvedValue({ id: 'member', role, treeId: null, isActive: true });
      expect((await service.getReadableScope('member')).accessibleUserIds).toEqual(['member']);
    }
  });
  it('rejects inactive accounts', async () => {
    db.user.findUnique.mockResolvedValue({ id: 'circle', role: UserRole.CIRCLE_LEADER, treeId: null, isActive: false });
    await expect(service.getReadableScope('circle')).rejects.toBeInstanceOf(ForbiddenException);
  });
});
