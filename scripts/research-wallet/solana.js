import { getWallets } from '@wallet-standard/app';
import {address, appendTransactionMessageInstruction, createNoopSigner, createTransactionMessage,
  compileTransaction, getTransactionEncoder, pipe, setTransactionMessageFeePayer, setTransactionMessageLifetimeUsingBlockhash} from '@solana/kit';
import {findAssociatedTokenPda, getTransferCheckedInstruction, TOKEN_PROGRAM_ADDRESS} from '@solana-program/token';
import bs58 from 'bs58';

const chain = 'solana:mainnet';
export async function connect() {
  const available = getWallets().get().filter(w => w.features['standard:connect'] &&
    w.features['solana:signMessage'] && w.features['solana:signAndSendTransaction']);
  const wallet = available.find(w => /MetaMask/i.test(w.name)) ||
    available.find(w => /Phantom/i.test(w.name)) || available[0];
  if (!wallet) throw Error('Open this page in a browser with a Solana wallet that supports Wallet Standard and message signing.');
  const {accounts} = await wallet.features['standard:connect'].connect();
  const account = accounts.find(a => a.chains.includes(chain));
  if (!account) throw Error('Select a Solana mainnet account in your wallet.');
  return {
    address: account.address,
    name: wallet.name,
    async sign(message) {
      const [result] = await wallet.features['solana:signMessage'].signMessage({account, message: new TextEncoder().encode(message)});
      return bs58.encode(result.signature);
    },
    async transfer(order, token, recentBlockhash) {
      if (!wallet.accounts.some(a => a.address === account.address)) throw Error('Reconnect the original wallet.');
      const payer = address(account.address);
      const mint = address(token);
      const [source] = await findAssociatedTokenPda({owner:payer,mint,tokenProgram:TOKEN_PROGRAM_ADDRESS});
      const ix = getTransferCheckedInstruction({source,mint,destination:address(order.receiver),
        authority:createNoopSigner(payer),amount:BigInt(order.amount),decimals:6});
      const message = pipe(createTransactionMessage({version:'legacy'}),
        v => setTransactionMessageFeePayer(payer,v),
        v => setTransactionMessageLifetimeUsingBlockhash(recentBlockhash,v),
        v => appendTransactionMessageInstruction(ix,v));
      const transaction = getTransactionEncoder().encode(compileTransaction(message));
      const [result] = await wallet.features['solana:signAndSendTransaction'].signAndSendTransaction({account, chain, transaction});
      return bs58.encode(result.signature);
    }
  };
}
