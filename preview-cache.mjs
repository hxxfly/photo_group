export class PreviewCache {
  constructor(load, concurrency=2, limit=128) { this.load=load;this.concurrency=concurrency;this.limit=limit;this.cache=new Map();this.pending=new Map();this.queue=[];this.active=0; }
  get(key, priority=false) {
    if(this.cache.has(key)){const value=this.cache.get(key);this.cache.delete(key);this.cache.set(key,value);return Promise.resolve(value)}
    if(this.pending.has(key)){if(priority){const index=this.queue.findIndex(job=>job.key===key);if(index>0)this.queue.unshift(this.queue.splice(index,1)[0])}return this.pending.get(key)}
    let resolve,reject;const promise=new Promise((ok,fail)=>{resolve=ok;reject=fail});
    this.pending.set(key,promise);if(priority)this.queue.unshift({key,resolve,reject});else this.queue.push({key,resolve,reject});this.run();return promise;
  }
  run(){
    while(this.active<this.concurrency&&this.queue.length){
      const job=this.queue.shift();this.active++;
      let task;try{task=Promise.resolve(this.load(job.key))}catch(error){task=Promise.reject(error)}
      task.then(value=>{this.cache.set(job.key,value);while(this.cache.size>this.limit)this.cache.delete(this.cache.keys().next().value);job.resolve(value)},job.reject)
        .finally(()=>{this.pending.delete(job.key);this.active--;this.run()});
    }
  }
}
