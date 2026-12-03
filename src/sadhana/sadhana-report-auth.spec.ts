import { ForbiddenException } from '@nestjs/common';
import { SadhanaController } from './sadhana.controller';

describe('Sadhana member report authentication', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const other = '22222222-2222-4222-8222-222222222222';
  const member = '33333333-3333-4333-8333-333333333333';
  let service: any;
  let controller: SadhanaController;
  beforeEach(() => {
    service = { getMemberSadhanaHistory: jest.fn().mockResolvedValue({ entries: [] }), emailSadhanaReport: jest.fn() };
    controller = new SadhanaController(service);
  });
  it('rejects forged facilitator identity for history and email', async () => {
    await expect(controller.getMemberSadhanaHistory({user: {userId: other}}, id, member)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.emailMembersSadhanaReport({user: {userId: other}}, {facilitatorUserId:id, email:'test@example.com'})).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.getMemberSadhanaHistory).not.toHaveBeenCalled();
    expect(service.emailSadhanaReport).not.toHaveBeenCalled();
  });
  it('accepts the authenticated facilitator and delegates to role-scoped service', async () => {
    await controller.getMemberSadhanaHistory({user: {userId: id}}, id, member);
    expect(service.getMemberSadhanaHistory).toHaveBeenCalledWith(expect.objectContaining({facilitatorUserId:id, memberUserId:member}));
  });
});
