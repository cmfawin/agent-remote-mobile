// 把插件装到这台 Mac 的全部 Claude 会话。node claude-input/install.mjs 安装或更新；加 --remove 撤销。
// 已经打开的会话要重开后生效。没装或没生效时，消息照常送达，只是显示为别的会话转来。
import {execFileSync} from 'node:child_process'
import {cpSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'

const NAME='ar-input',MARKET='agent-remote-input',id=NAME+'@'+MARKET
const data=join(homedir(),'.agent-remote'),market=join(data,'claude-plugin'),plugin=join(market,NAME)
const cli=process.env.AR_CLAUDE||'claude'
const claude=(...a)=>execFileSync(cli,['plugin',...a,'--scope','user'],{cwd:data,stdio:['ignore','pipe','pipe'],encoding:'utf8'})
const quiet=(...a)=>{try{claude(...a);return true}catch{return false}}
mkdirSync(data,{recursive:true,mode:0o700})
if(process.argv.includes('--remove')){
 quiet('uninstall',id);quiet('marketplace','remove',MARKET)
 rmSync(market,{recursive:true,force:true})
 console.log('已撤销')
}else{
 rmSync(market,{recursive:true,force:true})
 mkdirSync(join(market,'.claude-plugin'),{recursive:true})
 cpSync(new URL('./plugin',import.meta.url),plugin,{recursive:true})
 const hook=join(plugin,'hooks/register.js')
 writeFileSync(hook,readFileSync(hook,'utf8').replace('__DIR__',()=>join(data,'claude-input')))
 writeFileSync(join(market,'.claude-plugin/marketplace.json'),JSON.stringify({name:MARKET,owner:{name:'Agent Remote'},plugins:[{name:NAME,source:'./'+NAME,description:'远程消息按本人输入提交'}]}))
 // 先卸后装，保证更新后的内容生效
 quiet('uninstall',id)
 claude('marketplace','add',market)
 claude('install',id)
 console.log('已安装，新打开的 Claude 会话生效')
}
