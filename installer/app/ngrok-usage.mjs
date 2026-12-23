// 只记录公网入口的请求数和实际写出的正文大小，不存 URL、设备、消息或附件。
import {createHash} from 'node:crypto'

const hour=3600000
const floorHour=ms=>Math.floor(ms/hour)*hour
const month=ms=>new Date(ms).toISOString().slice(0,7)

export function ngrokMeter(db,origin,clock=Date.now){
 const host=new URL(origin).host
 const site=createHash('sha256').update(host).digest('hex')
 db.exec(`
  CREATE TABLE IF NOT EXISTS ngrok_hours(
   site TEXT, at INTEGER, requests INTEGER, bytes INTEGER, PRIMARY KEY(site,at));
  CREATE TABLE IF NOT EXISTS ngrok_months(
   site TEXT, period TEXT, since INTEGER, calibrated INTEGER, revision INTEGER,
   request_offset INTEGER, byte_offset INTEGER, PRIMARY KEY(site,period));
 `)
 const current=db.prepare('SELECT * FROM ngrok_months WHERE site=? AND period=?')
 const prior=db.prepare('SELECT 1 FROM ngrok_months WHERE site=? AND period<? LIMIT 1')
 const start=db.prepare('INSERT OR IGNORE INTO ngrok_months VALUES(?,?,?,NULL,0,0,0)')
 const add=db.prepare(`INSERT INTO ngrok_hours VALUES(?,?,?,?)
  ON CONFLICT(site,at) DO UPDATE SET requests=requests+excluded.requests,bytes=bytes+excluded.bytes`)
 const total=db.prepare(`SELECT COALESCE(SUM(requests),0) AS requests,COALESCE(SUM(bytes),0) AS bytes
  FROM ngrok_hours WHERE site=? AND at>=? AND at<?`)
 const update=db.prepare(`UPDATE ngrok_months SET calibrated=?,revision=revision+1,request_offset=?,byte_offset=?
  WHERE site=? AND period=? AND revision=?`)
 let active,failed=false
 function ensure(now){
  const period=month(now)
  if(period!==active){
   start.run(site,period,now)
   db.prepare('DELETE FROM ngrok_hours WHERE site=? AND at<?').run(site,now-40*24*hour)
   active=period
  }
  return period
 }
 ensure(clock())
 function count(requests,bytes){
  try{
   const now=clock()
   ensure(now)
   add.run(site,floorHour(now),requests,bytes)
  }catch{failed=true} // 统计故障不得阻断会话或文件传输
 }
 function track(req,res){
  if(req.headers.host!==host)return
  count(1,0)
  for(const method of ['write','end']){
   const original=res[method]
   res[method]=function(chunk,encoding,...rest){
    const result=original.apply(this,arguments)
    if(chunk&&typeof chunk!=='function'&&req.method!=='HEAD'&&![204,304].includes(this.statusCode)){
     count(0,typeof chunk==='string'?Buffer.byteLength(chunk,typeof encoding==='string'?encoding:'utf8'):chunk.byteLength)
    }
    return result
   }
  }
 }
 function snapshot(){
  const now=clock(),period=ensure(now),row=current.get(site,period)
  const from=Date.parse(period+'-01T00:00:00Z'),d=new Date(from)
  const reset=Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1)
  const raw=total.get(site,from,reset)
  const requests=raw.requests+row.request_offset,bytes=raw.bytes+row.byte_offset
  const partial=!row.revision&&!prior.get(site,period)&&row.since>from
  // 只用完整小时估计速度。校准只修正累计量，不把补录数字计入消耗速度。
  const end=floorHour(now),begin=Math.max(end-7*24*hour,Math.ceil(row.since/hour)*hour)
  const days=(end-begin)/(24*hour)
  let runway=null
  if(!partial&&!failed&&days>=1){
   const recent=total.get(site,begin,end)
   const left=Math.min((20000-requests)*days/(recent.requests||0),(1e9-bytes)*days/(recent.bytes||0))
   if(Number.isFinite(left))runway=Math.max(0,Math.floor(left))
  }
  return {period,reset,at:now,since:row.since,calibrated:row.calibrated,revision:row.revision,
   partial,failed,requests,bytes,requestLimit:20000,byteLimit:1e9,runway}
 }
 function calibrate(q){
  const now=clock(),period=ensure(now)
  if(q.period!==period||!Number.isSafeInteger(q.revision)||q.revision<0||
    !Number.isSafeInteger(q.requests)||q.requests<0||q.requests>1e9||
    !Number.isSafeInteger(q.bytes)||q.bytes<0||q.bytes>1e13)return null
  const raw=total.get(site,Date.parse(period+'-01T00:00:00Z'),floorHour(now)+hour)
  if(!update.run(now,q.requests-raw.requests,q.bytes-raw.bytes,site,period,q.revision).changes)return null
  failed=false
  return snapshot()
 }
 return {track,snapshot,calibrate}
}
