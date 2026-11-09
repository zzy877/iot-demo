const {test}=require('node:test');
const assert=require('node:assert/strict');
const net=require('node:net');
const {spawn}=require('node:child_process');
const path=require('node:path');
const fs=require('node:fs');
const project=process.env.IOT_PROJECT||path.resolve(__dirname,'..');
const mqtt=require(path.join(project,'node_modules/mqtt'));
const aedesFactory=require(path.join(project,'node_modules/aedes'));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,timeout=6000){const deadline=Date.now()+timeout;let last;while(Date.now()<deadline){try {last=await fn();if(last)return last;}catch(e){last=e;}await delay(40);}throw new Error('Condition timed out: '+String(last));}
async function availablePort(){const s=net.createServer();await new Promise((r,j)=>s.once('error',j).listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));return port;}
test('MQTT and HTTP integration',async t=>{
 const aedes=aedesFactory();const broker=net.createServer(aedes.handle);
 await new Promise((r,j)=>broker.once('error',j).listen(0,'127.0.0.1',r));
 const mqttPort=broker.address().port,httpPort=await availablePort();
 const mqttUrl=`mqtt://127.0.0.1:${mqttPort}`;
 const env={...process.env,PORT:String(httpPort),MQTT_URL:mqttUrl,TOPIC:'iot/lab/test'};
 const child=spawn(process.execPath,['server.js'],{cwd:project,env,windowsHide:true});
 let output='';child.stdout.on('data',x=>output+=x);child.stderr.on('data',x=>output+=x);
 let pub;const base=`http://127.0.0.1:${httpPort}`;
 const data=()=>fetch(base+'/api/data',{signal:AbortSignal.timeout(1500)}).then(r=>r.json());
 t.after(async()=>{if(pub)await pub.endAsync(true);child.kill();await new Promise(r=>aedes.close(r));await new Promise(r=>broker.close(r));});
 const send=async payload=>pub.publishAsync('iot/lab/test',typeof payload==='string'?payload:JSON.stringify(payload),{qos:0});
 await t.test('empty state before MQTT samples',async()=>{
  const s=await until(async()=>{const x=await data();return x.mqtt.connected&&x;},12000).catch(e=>{throw new Error(e.message+' SERVER OUTPUT '+output)});
  assert.equal(s.latest,null);assert.deepEqual(s.history,[]);assert.equal(s.canControl,false);
 });
 pub=await mqtt.connectAsync(mqttUrl,{reconnectPeriod:0});
 let first={deviceId:'test-sensor',ts:Date.now(),temperature:22.45,humidity:47.12};
 await t.test('MQTT payload equals latest HTTP sample',async()=>{
  await send(first);const s=await until(async()=>{const x=await data();return x.latest?.ts===first.ts&&x;});assert.deepEqual(s.latest,first);assert.equal(s.stats.accepted,1);
 });
 await t.test('reject malformed JSON, wrong types, humidity bounds and timestamp',async()=>{
  const bad=['{broken', {...first,temperature:'22'}, {...first,humidity:101}, {...first,ts:1}, {...first,deviceId:''}];
  for(const x of bad)await send(x);
  const s=await until(async()=>{const x=await data();return x.stats.invalid>=bad.length&&x;});assert.equal(s.stats.accepted,1);assert.deepEqual(s.latest,first);
 });
 await t.test('history is limited to the newest 100 valid MQTT samples',async()=>{
  const start=Date.now();for(let i=0;i<110;i++)await send({deviceId:'burst-test',ts:start+i,temperature:20+i/100,humidity:40+i/100});
  const s=await until(async()=>{const x=await data();return x.stats.accepted===111&&x;});assert.equal(s.history.length,100);assert.equal(s.latest.ts,start+109);assert.equal(s.history[0].ts,start+10);
 });
 await t.test('independent webpage refuses publisher control',async()=>{
  const r=await fetch(base+'/api/control',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'pause'})});assert.equal(r.status,409);
 });
 await t.test('unknown action returns a client error',async()=>{
  const r=await fetch(base+'/api/control',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'delete'})});assert.equal(r.status,400);
 });
 await t.test('invalid HTTP JSON is handled without crashing',async()=>{
  const r=await fetch(base+'/api/control',{method:'POST',headers:{'Content-Type':'application/json'},body:'{broken'});assert.equal(r.status,400);assert.ok((await data()).latest);
 });
 await t.test('HTML, CSS and browser script are served locally',async()=>{
  for(const url of ['/','/styles.css','/app.js']){const r=await fetch(base+url);assert.equal(r.status,200);assert.ok((await r.text()).length>50);}
 });
 await t.test('source inactivity is marked stale',async()=>{
  await delay(6300);const s=await data();assert.equal(s.stale,true);assert.ok(s.latest);
 });
 await t.test('new MQTT data clears the stale state',async()=>{
  const sample={...first,ts:Date.now()};await send(sample);const s=await until(async()=>{const x=await data();return x.latest?.ts===sample.ts&&x;});assert.equal(s.stale,false);
 });
 await t.test('MQTT disconnection is reported by the API',async()=>{
  await pub.endAsync(true);pub=null;for(const c of Object.values(aedes.clients))c.close();
  const s=await until(async()=>{const x=await data();return !x.mqtt.connected&&x;});assert.equal(s.mqtt.connected,false);
 });
});
