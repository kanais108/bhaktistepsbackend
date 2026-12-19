import { EventsService } from './events.service';
import { PrismaService } from '../prisma/prisma.service';
import { AccessScopeService } from '../authz/access-scope.service';
import { CreateEventSeriesDto } from './dto/create-event-series.dto';

describe('EventsService enhancements',()=>{
  let service:EventsService;
  let db:any,scope:any;
  const admin={id:'admin',role:'SUPER_ADMIN',isActive:true,treeId:null};
  const member={id:'member',role:'DEVOTEE',isActive:true,treeId:null};
  function series():CreateEventSeriesDto{
    const start=Date.now()+86400000;
    const occurrences=[0,7].map(n=>({
      startsAt:new Date(start+n*86400000).toISOString(),
      endsAt:new Date(start+n*86400000+3600000).toISOString(),
    }));
    return {templeId:'temple',title:'Weekly kirtan',category:'kirtan',startsAt:occurrences[0].startsAt,endsAt:occurrences[0].endsAt,occurrences} as CreateEventSeriesDto;
  }
  beforeEach(()=>{
    db={
      temple:{findFirst:jest.fn().mockResolvedValue({id:'temple'})},
      group:{findFirst:jest.fn().mockResolvedValue({id:'group'})},
      programMember:{findMany:jest.fn().mockResolvedValue([])},
      groupMember:{findMany:jest.fn().mockResolvedValue([{groupId:'group',group:{templeId:'temple'}}])},
      event:{findFirst:jest.fn().mockResolvedValue(null),findMany:jest.fn().mockResolvedValue([]),createMany:jest.fn().mockResolvedValue({count:2}),updateMany:jest.fn().mockResolvedValue({count:2})},
      eventRegistration:{upsert:jest.fn().mockResolvedValue({status:'going'}),deleteMany:jest.fn().mockResolvedValue({count:1})},
      $queryRaw:jest.fn().mockResolvedValue([]),
    };
    db.$transaction=jest.fn(async callback=>callback(db));
    scope={getUserOrThrow:jest.fn().mockResolvedValue(admin),getReadableScope:jest.fn().mockResolvedValue({currentUser:member,accessibleUserIds:['member']})};
    service=new EventsService(db as PrismaService,scope as AccessScopeService);
  });
  it('creates a single linked series atomically',async()=>{
    const result=await service.createSeries(series(),'admin');
    expect(result.count).toBe(2);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    const rows=db.event.createMany.mock.calls[0][0].data;
    expect(rows).toHaveLength(2);
    expect(rows[0].seriesId).toBe(result.seriesId);
    expect(rows[1].seriesId).toBe(result.seriesId);
  });
  it('rejects duplicate series without creating any rows',async()=>{
    db.event.findFirst.mockResolvedValue({id:'existing'});
    await expect(service.createSeries(series(),'admin')).rejects.toThrow('already exists');
    expect(db.event.createMany).not.toHaveBeenCalled();
  });
  it('rejects overlapping occurrences',async()=>{
    const dto=series();dto.occurrences[1]={...dto.occurrences[0]};
    await expect(service.createSeries(dto,'admin')).rejects.toThrow('non-overlapping');
    expect(db.event.createMany).not.toHaveBeenCalled();
  });
  it('rejects recurrence creation by ordinary members',async()=>{
    scope.getUserOrThrow.mockResolvedValue(member);
    await expect(service.createSeries(series(),'member')).rejects.toThrow('administrator');
  });
  it('limits ordinary member reads to assigned group and congregation',async()=>{
    await service.findAllScoped('member');
    expect(db.event.findMany.mock.calls[0][0].where).toEqual({
      isActive:true,OR:[{groupId:{in:['group']}},{groupId:null,templeId:{in:['temple']}}],
    });
  });
  it('preserves existing congregation-wide circle leader reads',async()=>{
    scope.getReadableScope.mockResolvedValue({currentUser:{...member,role:'CIRCLE_LEADER'},accessibleUserIds:null});
    await service.findAllScoped('member');
    expect(db.event.findMany.mock.calls[0][0].where).toEqual({isActive:true});
  });
  it('includes active enrolled group memberships',async()=>{
    db.programMember.findMany.mockResolvedValue([{batch:{group:{id:'batch-group',templeId:'batch-temple'}}}]);
    await service.findAllScoped('member');
    expect(db.event.findMany.mock.calls[0][0].where.OR).toEqual([
      {groupId:{in:['group','batch-group']}},{groupId:null,templeId:{in:['temple','batch-temple']}},
    ]);
  });
  it('denies RSVP when event is not in readable scope',async()=>{
    await expect(service.setRsvp('event','member','going')).rejects.toThrow('not available');
    expect(db.eventRegistration.upsert).not.toHaveBeenCalled();
  });
  it('upserts RSVP only for the authenticated member',async()=>{
    db.event.findFirst.mockResolvedValue({id:'event',endsAt:new Date(Date.now()+3600000)});
    await expect(service.setRsvp('event','member','going')).resolves.toEqual({rsvpStatus:'going'});
    expect(db.eventRegistration.upsert.mock.calls[0][0].where).toEqual({eventId_userId:{eventId:'event',userId:'member'}});
  });
  it('cancels future occurrences without deleting attendance',async()=>{
    await service.cancelSeries('series','admin');
    expect(db.event.updateMany.mock.calls[0][0]).toEqual({where:{seriesId:'series',isActive:true,startsAt:{gt:expect.any(Date)}},data:{isActive:false}});
  });
});
