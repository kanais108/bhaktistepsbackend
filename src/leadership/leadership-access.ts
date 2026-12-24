import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { devotionalMemberIds } from '../authz/devotional-member-scope';

export const uuid = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export async function activeActor(db: PrismaService, id: string) {
  const actor = await db.user.findUnique({where:{id},select:{id:true,role:true,isActive:true,treeId:true}});
  if (!actor?.isActive) throw new ForbiddenException('Active account required');
  return actor;
}
// Do not turn a Circle Leader's organisation-wide READ access into write access.
// Mutations use reporting relationships/active rosters; admin must select explicit IDs.
export async function careScope(db: PrismaService, id: string): Promise<string[]> {
  const actor = await activeActor(db,id);
  if (![UserRole.SUPER_ADMIN,UserRole.CIRCLE_LEADER,UserRole.SECTOR_LEADER,UserRole.SERVANT_LEADER].includes(actor.role as any))
    throw new ForbiddenException('Leadership account required');
  if (actor.role === UserRole.SUPER_ADMIN) {
    return (await db.user.findMany({where:{role:UserRole.DEVOTEE,isActive:true},select:{id:true}})).map(u=>u.id);
  }
  if (actor.role !== UserRole.CIRCLE_LEADER) {
    const scope = await devotionalMemberIds(db,actor);
    return (await db.user.findMany({where:{id:{in:scope??[]},role:UserRole.DEVOTEE,isActive:true},select:{id:true}})).map(u=>u.id);
  }
  const leaders = [actor.id];
  if (actor.treeId) {
    const sectors=await db.user.findMany({where:{treeId:actor.treeId,reportsToUserId:actor.id,role:UserRole.SECTOR_LEADER,isActive:true},select:{id:true}});
    leaders.push(...sectors.map(u=>u.id));
    const servants=await db.user.findMany({where:{treeId:actor.treeId,reportsToUserId:{in:leaders},role:UserRole.SERVANT_LEADER,isActive:true},select:{id:true}});
    leaders.push(...servants.map(u=>u.id));
  }
  const [direct,roster]=await Promise.all([
    db.user.findMany({where:{reportsToUserId:{in:leaders},role:UserRole.DEVOTEE,isActive:true},select:{id:true}}),
    db.programMember.findMany({where:{isActive:true,batch:{isActive:true,program:{isActive:true},leaderId:{in:leaders}},user:{isActive:true,role:UserRole.DEVOTEE}},select:{userId:true}})
  ]);
  return [...new Set([...direct.map(u=>u.id),...roster.map(u=>u.userId)])];
}
export function checkedRecipients(input: unknown, allowed: string[], max=200): string[] {
  if (!Array.isArray(input)||input.length<1||input.length>max||!input.every(uuid))
    throw new BadRequestException('Select valid members');
  const ids=[...new Set(input as string[])];
  if(ids.length!==input.length) throw new BadRequestException('Duplicate members');
  const scope=new Set(allowed);
  if(ids.some(id=>!scope.has(id)))throw new ForbiddenException('Member outside your assigned scope');
  return ids;
}
