const $ = id => document.getElementById(id);
const api = 'https://research.goodalexander.com:18443/ga-research/portal/';
const treasury = '0x1455Bd7FBfBF92a171eF36025E13959E3b0ad8c0';
const rails = {
  Ethereum: [1,'0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',treasury],
  Base: [8453,'0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',treasury],
  Solana: [null,'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v','CUbgPVAj3XaytAwQAF7Tv4bipmDx88XP7shSRMhJyKAG']
};
const dollars = n => (n / 1e6).toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:6});
const date = t => new Date(t*1000).toLocaleString();
let token, wallet, network, config, order, receipt, timer, pending, busy=false;
const notice = s => { $('notice').textContent=s; };
const failure = err => notice(err.code===4001 ? 'Wallet request cancelled.' : err.message || 'Please try again.');
async function request(path, body) {
  const headers = token ? {Authorization:'Bearer '+token} : {};
  if (body) headers['Content-Type']='application/json';
  const res = await fetch(api+path,{method:body?'POST':'GET',body:JSON.stringify(body),headers,
    credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(25000)});
  if (res.status===401 && token) {
    reset();
    throw Error('Session expired. Sign in again with the same wallet.');
  }
  const data = await res.json();
  if(!res.ok) throw Error(data.message || data.error || 'Service unavailable. Please retry.');
  return data;
}
function handle(id, fn) {
  const button=typeof id==='string' ? $(id) : id;
  button.onclick=async () => {
    if(busy) return;
    busy=true;
    notice('');
    button.setAttribute('aria-busy','true');
    $('network').disabled=true;
    try { await fn(); }
    catch(err) { failure(err); }
    finally { busy=false; button.removeAttribute('aria-busy'); $('network').disabled=false; }
  };
}
function hideKey() { $('token').textContent=''; $('secret').hidden=true; }
function reset() {
  clearTimeout(timer);
  token=wallet=order=receipt=pending=undefined;
  hideKey();
  for(const id of ['address','totals','available','payments','keys','hash','receiver','paymentNote']) $(id).replaceChildren();
  for(const id of ['account','details','order','receipt']) $(id).hidden=true;
  $('access').hidden=false;
  notice('');
}
function rail() {
  const r=config.networks[network];
  if(r?.asset!==rails[network][1] || r.chainId!==rails[network][0]) throw Error('Payment network mismatch.');
  return r;
}
const providers=[];
window.addEventListener('eip6963:announceProvider',e=>providers.push(e.detail));
window.dispatchEvent(new Event('eip6963:requestProvider'));
async function connectEvm() {
  const provider = providers.find(p=>p.info.rdns==='io.metamask')?.provider ||
    (window.ethereum?.providers||[window.ethereum]).find(p=>p?.isMetaMask);
  if(!provider) throw Error('Open this page in the MetaMask browser or connect using the MetaMask extension.');
  const rpc=(method,params=[])=>provider.request({method,params});
  const [address]=await rpc('eth_requestAccounts');
  return {
    name:'MetaMask',address,
    sign:message=>rpc('personal_sign',['0x'+Array.from(new TextEncoder().encode(message),v=>v.toString(16).padStart(2,'0')).join(''),address]),
    async transfer(intent,asset) {
      const chainId='0x'+rail().chainId.toString(16);
      if(await rpc('eth_chainId')!==chainId) await rpc('wallet_switchEthereumChain',[{chainId}]);
      if(await rpc('eth_chainId')!==chainId || (await rpc('eth_accounts'))[0]?.toLowerCase()!==address.toLowerCase())
        throw Error('Reconnect the original account on '+network+'.');
      const data='0xa9059cbb'+intent.receiver.slice(2).padStart(64,'0')+intent.amount.toString(16).padStart(64,'0');
      return rpc('eth_sendTransaction',[{chainId,from:address,to:asset,value:'0x0',data}]);
    }
  };
}
$('network').onchange=()=> {
  $('connect').textContent=$('network').value==='Solana'?'Connect Solana wallet':'Connect MetaMask';
  notice('');
};
handle('connect',async()=>{
  if(window.top!==window.self) throw Error('Open the checkout directly on goodalexander.com.');
  network=$('network').value;
  wallet=network==='Solana' ? await (await import('./solana.js')).connect() : await connectEvm();
  const challenge=await request('challenge',{network,address:wallet.address});
  if(!challenge.message.startsWith('Sign in to GoodAlexander Research\nhttps://goodalexander.com\nWallet ') ||
     !challenge.message.toLowerCase().includes(wallet.address.toLowerCase())) throw Error('Invalid sign-in request.');
  const signature=await wallet.sign(challenge.message);
  token=(await request('login',{id:challenge.id,signature})).token;
  timer=setTimeout(()=>{ reset();notice('Session expired. Sign in again.'); },1800000);
  $('access').hidden=true;
  $('available').textContent='Loading…';
  $('account').hidden=false;
  $('address').textContent=network+' · '+wallet.name+' · '+wallet.address;
  $('funding').hidden=!rail().enabled;
  $('paymentNote').textContent=rail().enabled?'Review the payment before signing. Use this checkout for all deposits.':'Top-ups are temporarily paused.';
  try { await refresh(); }
  catch(err) { reset(); throw err; }
});
handle('logout',async()=>{try { await request('logout',{}); } finally { reset(); }});
function item(parent,title,sub,action,fn) {
  const row=document.createElement('div'), copy=document.createElement('div'), detail=document.createElement('small');
  row.className='item';
  detail.textContent=sub;
  copy.append(title,detail);
  row.append(copy);
  if(action) {
    const button=document.createElement('button');
    button.textContent=action;
    handle(button,fn);
    row.append(button);
  }
  $(parent).append(row);
}
async function refresh() {
  const session=token;
  const {keys,payments,balance}=await request('account');
  if(!session || token!==session) return;
  $('details').hidden=false;
  pending=payments.some(p=>p.pending);
  $('available').textContent=dollars(balance.available);
  $('totals').textContent=dollars(balance.funded)+' funded · '+dollars(balance.held)+' reserved · '+dollars(balance.spent)+' spent';
  $('issue').disabled=!balance.funded || keys.filter(k=>!k.revoked).length>=10;
  $('issueNote').textContent=balance.funded?'All active keys share this balance. Up to ten keys can be active.':pending?'Payment received. You can create your key as soon as it’s confirmed.':'Add USDC to create your first key.';
  $('keys').replaceChildren();
  for(const k of keys) item('keys',k.prefix+'… · '+(k.revoked?'Revoked':'Active')+' · '+k.jobs+' jobs · '+dollars(k.spent),
    k.revoked?'Revoked '+date(k.revoked):k.last_used?'Last used '+date(k.last_used):'Never used',
    !k.revoked && 'Revoke',async()=>{
      if(!confirm('Permanently revoke '+k.prefix+'…? This key will lose access to its jobs.')) return;
      await request('revoke',{id:k.id});
      if($('token').textContent.startsWith(k.prefix)) hideKey();
      await refresh();
    });
  $('payments').replaceChildren();
  if(!payments.length) $('payments').textContent='No payments yet.';
  for(const p of payments) {
    if(p.tx && p.tx===receipt?.tx) {
      $('receipt').hidden=true;
      receipt=undefined;
      $('paymentNote').textContent='Payment confirmed. Your balance is ready.';
    }
    const status=p.tx?'Credited':p.pending?'Received, confirming. Usually '+(p.network==='Ethereum'?'about a minute':'under 30 seconds'):p.issue || (Date.now()>p.expires*1000?'Expired':'Unpaid');
    item('payments',p.network+' · '+dollars(p.amount)+' · '+status,date(p.paid||p.created)+' · '+(p.tx||p.pending||'Order '+p.id.slice(0,8)),
      !p.tx && !p.pending && 'Submit receipt',async()=>{
        const tx=prompt('Already paid this order? Paste your transaction ID. Do not send a second transfer.');
        if(tx?.trim()) await submit({id:p.id,tx:tx.trim()});
      });
  }
}
handle('review',async()=>{
  if(!$('amount').reportValidity() || !$('amount').value) throw Error('Enter $1 to $1,000.');
  const amount=Math.round(Number($('amount').value)*1e6);
  const next=await request('intents',{amount,network});
  if(next.network!==network || next.amount!==amount || next.receiver!==rails[network][2]) throw Error('Payment details did not match. Please reload.');
  order=next;
  $('quote').textContent='Pay '+(order.amount/1e6)+' USDC on '+network;
  $('receiver').textContent=(network==='Solana'?'USDC token account ':'Recipient ')+order.receiver+' · Valid until '+date(order.expires);
  $('paymentNote').textContent='Only transfers confirmed on-chain within this order window can be credited automatically.';
  $('funding').hidden=true;
  $('order').hidden=false;
});
handle('cancel',()=>{
  order=undefined;
  $('order').hidden=true;
  $('funding').hidden=false;
  $('paymentNote').textContent='';
});
async function submit(info) {
  receipt=info;
  $('hash').textContent=info.tx;
  $('receipt').hidden=false;
  $('retry').hidden=false;
  $('paymentNote').textContent='Keep your transaction ID. If submission fails, retry this receipt without sending another transfer.';
  await request('settle',info);
  $('retry').hidden=true;
  $('receipt').hidden=true;
  $('funding').hidden=false;
  $('paymentNote').textContent='Payment received. This page updates by itself, and you can close it safely.';
  await refresh();
}
handle('retry',()=>submit(receipt));
handle('pay',async()=>{
  const intent=order;
  if(!intent || Date.now()+120000>=intent.expires*1000) throw Error('Order is expiring. Cancel and review a new payment.');
  config=await request('config');
  if(!rail().enabled) throw Error('Payments temporarily unavailable.');
  const lifetime=network==='Solana' ? await request('blockhash',{id:intent.id}) : null;
  let tx;
  try { tx=await wallet.transfer(intent,rail().asset,lifetime); }
  catch(err) {
    if(err.code===4001) throw err;
    order=undefined;
    $('order').hidden=true;
    $('funding').hidden=false;
    $('paymentNote').textContent='Check your wallet activity before trying again. If a payment was sent, use Submit receipt under Payments.';
    await refresh();
    throw err;
  }
  order=undefined;
  $('order').hidden=true;
  await submit({id:intent.id,tx});
});
handle('dismiss',hideKey);
handle('issue',async()=>{
  if(!$('secret').hidden) { $('secret').scrollIntoView({block:'center'}); return; }
  const {key}=await request('keys',{});
  $('token').textContent=key;
  $('secret').hidden=false;
  $('secret').scrollIntoView({block:'center'});
  await refresh();
});
handle('refresh',refresh);
setInterval(async()=>{
  if(token && !busy && !document.hidden && pending) {
    try {await refresh();} catch(err) {failure(err);}
  }
},4000);
window.addEventListener('pagehide',reset);
request('config').then(res=>{
  config=res;
  $('connect').disabled=false;
  notice('');
}).catch(()=>notice('Service unavailable. Reload this page to reconnect.'));
