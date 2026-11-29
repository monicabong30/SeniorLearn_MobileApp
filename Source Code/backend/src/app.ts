import 'dotenv/config'; import express from 'express'; import swaggerUi from 'swagger-ui-express'; import api from './routes/api.js'; import { openapi } from './openapi.js'; import { errorHandler } from './utils/http.js'; import { databaseReady, databaseStatus } from './database.js'; import { seniorLearnCors } from './cors.js';
const app=express();
if(process.env.NODE_ENV==='production' && !(process.env.CLIENT_ORIGIN || '').trim()) throw new Error('CLIENT_ORIGIN is required in production.');
const loginAttempts=new Map<string,{count:number;resetAt:number}>();
/** Test-only helper; it is not exposed through an HTTP route. */
export const resetLoginRateLimitForTests=()=>loginAttempts.clear();
const loginRateLimit=(req:express.Request,res:express.Response,next:express.NextFunction)=>{const key=req.ip||'unknown',now=Date.now(),entry=loginAttempts.get(key);if(!entry||entry.resetAt<=now){loginAttempts.set(key,{count:1,resetAt:now+15*60_000});return next();}entry.count++;if(entry.count>10){res.setHeader('Retry-After',Math.ceil((entry.resetAt-now)/1000));return res.status(429).json({error:'Too many sign-in attempts. Please try again later.'});}next();};
app.disable('x-powered-by'); if(process.env.TRUST_PROXY==='true')app.set('trust proxy',1); app.use(seniorLearnCors);
app.use(express.json({limit:'1mb'}));
const requireDatabase=(_req:express.Request,res:express.Response,next:express.NextFunction)=>databaseReady()?next():res.status(503).json({error:'Database is temporarily unavailable. Please try again shortly.',code:'DATABASE_UNAVAILABLE'});
app.get('/health',(_req,res)=>res.status(200).json({status:'ok'}));app.get('/ready',(_req,res)=>{const status=databaseStatus();res.status(status.status==='ok'?200:503).json(status);});app.use('/api',requireDatabase);app.use('/api/auth/login',loginRateLimit);app.use('/api',api);
app.use('/api-docs',swaggerUi.serve,swaggerUi.setup(openapi,{swaggerOptions:{persistAuthorization:true}}));app.use(errorHandler);export default app;
