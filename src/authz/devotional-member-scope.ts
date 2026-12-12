import { UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

// Read-only devotional scope. A facilitator's roster and reporting relationships
// both qualify; management/write authorization remains independent.
export async function devotionalMemberIds(db:PrismaService,actor:{id:string;role:UserRole}):Promise<string[]|null>{
 if(actor.role===UserRole.SUPER_ADMIN||actor.role===UserRole.CIRCLE_LEADER)return null;
 if(actor.role===UserRole.DEVOTEE)return [actor.id];
 const leaders=new Set([actor.id]);
 const allowed=new Set([actor.id]);
 if(actor.role===UserRole.SECTOR_LEADER){
  const children=await db.user.findMany({where:{reportsToUserId:actor.id,isActive:true,role:UserRole.SERVANT_LEADER},select:{id:true}});
  for(const c of children){leaders.add(c.id);allowed.add(c.id);}
 }
 const [direct,roster]=await Promise.all([
  db.user.findMany({where:{reportsToUserId:{in:[...leaders]},role:UserRole.DEVOTEE,isActive:true},select:{id:true}}),
  db.programMember.findMany({where:{isActive:true,batch:{isActive:true,program:{isActive:true},leaderId:{in:[...leaders]}},user:{isActive:true,role:UserRole.DEVOTEE}},select:{userId:true}}),
 ]);
 for(const u of direct)allowed.add(u.id);
 for(const r of roster)allowed.add(r.userId);
 return [...allowed];
}
