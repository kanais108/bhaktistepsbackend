import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { ProgramAttendanceService } from './program-attendance.service';

describe('Circle Leader attendance read scope', () => {
  let db: any;
  let service: ProgramAttendanceService;
  beforeEach(() => {
    db = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'circle', role: UserRole.CIRCLE_LEADER, treeId: null, isActive: true }) },
      programBatch: { findUnique: jest.fn().mockResolvedValue({ id: 'batch', leaderId: 'other', treeId: null, isActive: true, program: { isActive: true } }), findMany: jest.fn().mockResolvedValue([]) },
      programSession: { findMany: jest.fn().mockResolvedValue([]), create: jest.fn() },
    };
    service = new ProgramAttendanceService(db);
  });
  it('lists every active batch and reads unrelated batch sessions', async () => {
    await service.getMyBatches('circle');
    expect(db.programBatch.findMany).toHaveBeenCalledWith(expect.objectContaining({where: {isActive:true}}));
    await expect(service.getBatchSessions('circle','batch')).resolves.toEqual([]);
  });
  it('does not grant unrestricted session creation', async () => {
    await expect(service.createSession('circle', {batchId:'batch'} as any)).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.programSession.create).not.toHaveBeenCalled();
  });
});
