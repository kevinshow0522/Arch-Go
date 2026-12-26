import {env} from 'cloudflare:workers';
import {mcp} from '../../lib/mcp.mjs';
export const dynamic='force-dynamic';
export function POST(request:Request){return mcp(request,env.DB,env.BUCKET);}
