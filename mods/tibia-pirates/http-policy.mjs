/** Bound slow headers and open sockets by network peer; never trust a client-supplied forwarding header. */
export function applyHttpPolicy(server,{connectionsPerIp=64}={}){
  const peers=new Map();
  server.headersTimeout=5000;server.requestTimeout=10000;server.maxConnections=1024;
  server.on('connection',socket=>{
    const ip=socket.remoteAddress,count=peers.get(ip)??0;
    if(count>=connectionsPerIp){socket.destroy();return;}
    peers.set(ip,count+1);
    socket.once('close',()=>{const left=(peers.get(ip)??1)-1;if(left>0)peers.set(ip,left);else peers.delete(ip);});
  });
}
