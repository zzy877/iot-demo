const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const project=process.env.IOT_PROJECT||path.resolve(__dirname,'..');
const {startBroker}=require(path.join(project,'broker'));
const {startPublisher}=require(path.join(project,'publisher'));
const {createStore}=require(path.join(project,'store'));
const mqtt=require(path.join(project,'node_modules/mqtt'));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const bounded=(p,ms=2000)=>Promise.race([p,new Promise((_,j)=>{const t=setTimeout(()=>j(new Error('Cleanup timed out')),ms);t.unref()})]);
test('publisher pause and resume use the real MQTT channel',async t=>{
 const broker=await startBroker({port:0,silent:true});
 const observer=await mqtt.connectAsync(broker.url,{reconnectPeriod:0});
 const samples=[];observer.on('message',(_,m)=>samples.push(JSON.parse(m.toString())));
 await observer.subscribeAsync('iot/lifecycle');
 const pub=startPublisher({url:broker.url,topic:'iot/lifecycle',intervalMs:40,silent:true});
 t.after(async()=>{await pub.stop();await observer.endAsync(true);await bounded(broker.close());});
 await pub.ready;await delay(160);assert.ok(samples.length>=2);
 for(const x of samples){assert.equal(x.deviceId,'sensor-001');assert.ok(x.temperature>=20&&x.temperature<=25);assert.ok(x.humidity>=40&&x.humidity<=50)}
 pub.pause();await delay(50);const n=samples.length;await delay(150);assert.equal(samples.length,n);
 pub.resume();await delay(120);assert.ok(samples.length>n);
 await bounded(pub.stop());const stopped=samples.length;await delay(120);assert.equal(samples.length,stopped);
});
test('broker cleanup closes still-connected clients',async()=>{
 const broker=await startBroker({port:0,silent:true});
 const client=await mqtt.connectAsync(broker.url,{reconnectPeriod:0});
 try {await bounded(Promise.all([broker.close(),broker.close()]));assert.equal(broker.server.listening,false);}
 finally {await client.endAsync(true)}
});
test('history stays in sample timestamp order when delivery is out of order',()=>{
 const now=Date.now(),store=createStore();
 for(const ts of [now,now-1000,now-500])store.ingest({deviceId:'ordering-test',ts,temperature:22,humidity:45});
 const s=store.snapshot();assert.deepEqual(s.history.map(x=>x.ts),[now-1000,now-500,now]);assert.equal(s.latest.ts,now);
});
