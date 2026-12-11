import {z} from "zod";
export const schema=z.object({tenantId:z.string().regex(/^[1-9][0-9]{0,18}$/),requestId:z.string().uuid(),brandId:z.string().min(1),title:z.string().trim().min(1).max(80),network:z.enum(["Meta Ads","Instagram","Google Ads","TikTok Ads"]),scheduledAt:z.string().datetime().nullable(),conversions:z.number().int().min(0).max(1000000),cost:z.number().min(0).max(100000000),income:z.number().min(0).max(100000000)});
export type CalendarInput=z.infer<typeof schema>;
