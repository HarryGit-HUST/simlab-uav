const el=(tag,text)=>Object.assign(document.createElement(tag),text==null?{}:{textContent:text});
export async function askForm(title, fields, confirm='保存'){
  const dialog=el('dialog'); dialog.className='v2-dialog';
  const form=el('form'); dialog.append(form); form.append(el('h2',title));
  const values={};
  for(const field of fields){
    const label=el('label',field.label); label.className='v2-label';
    const input=el(field.options?'select':field.type==='textarea'?'textarea':'input');
    if(field.options)for(const [value,text] of field.options)input.add(new Option(text,value));
    else if(field.type!=='textarea')input.type=field.type||'text';
    input.required=field.required??true;if(field.value!==undefined)input.value=field.value;values[field.name]=input;
    label.append(input);form.append(label);
  }
  const actions=el('div');actions.className='v2-actions';
  const ok=el('button',confirm);ok.className='primary';const cancel=el('button','取消');cancel.type='button';cancel.onclick=()=>dialog.close();
  actions.append(cancel,ok);form.append(actions);document.body.append(dialog);dialog.showModal();
  return await new Promise(resolve=>{
    form.onsubmit=e=>{e.preventDefault();resolve(Object.fromEntries(Object.entries(values).map(([k,v])=>[k,v.type==='file'?v.files[0]:v.value])));dialog.close();};
    dialog.addEventListener('close',()=>{dialog.remove();resolve(null);},{once:true});
  });
}
export async function editProject(value, save){
  const project=structuredClone(value);
  const dialog=el('dialog');dialog.className='v2-dialog';
  const top=el('div');top.className='v2-actions';top.append(el('h2','编辑实验程序'));
  const saveButton=el('button','保存程序');saveButton.className='primary';
  const close=el('button','取消');close.onclick=()=>dialog.close();
  const add=el('button','新建文件');
  top.append(add,close,saveButton);dialog.append(top);
  const entry=el('select');entry.setAttribute('aria-label','入口文件');
  const entryLabel=el('label','入口文件');entryLabel.className='v2-label';entryLabel.append(entry);dialog.append(entryLabel);
  const grid=el('div');grid.className='v2-code-grid';const list=el('nav');list.setAttribute('aria-label','程序文件');
  const code=el('textarea');code.spellcheck=false;code.setAttribute('aria-label','文件内容');code.setAttribute('wrap','off');
  const alert=el('p');alert.setAttribute('role','alert');grid.append(list,code);dialog.append(grid,alert);
  let active=project.entry;
  const draw=()=>{
    list.replaceChildren();entry.replaceChildren();
    for(const name of Object.keys(project.files)){
      if(name.endsWith('.py'))entry.add(new Option(name,name));
      const pick=el('button',name);pick.setAttribute('aria-current',String(name===active));pick.onclick=()=>{active=name;draw();};list.append(pick);
    }
    entry.value=project.entry;code.value=project.files[active]||'';
  };
  code.oninput=()=>project.files[active]=code.value;
  entry.onchange=()=>project.entry=entry.value;
  add.onclick=async()=>{const input=await askForm('新建文件',[{name:'path',label:'文件名（如 route.py）'}],'添加');if(!input)return;if(!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*(\/[a-zA-Z0-9_][a-zA-Z0-9_.-]*)*$/.test(input.path)||Object.hasOwn(project.files,input.path)){alert.textContent='文件名无效或已存在';return;}project.files[input.path]='';active=input.path;draw();};
  saveButton.onclick=async()=>{saveButton.disabled=true;alert.textContent='';try{await save(project);dialog.close();}catch(e){alert.textContent=e.message;}finally{saveButton.disabled=false;}};
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.append(dialog);draw();dialog.showModal();
}
export function describeEnvironment(info){
  const dialog=el('dialog');dialog.className='v2-dialog';dialog.append(el('h2','环境资源'));
  const dl=el('dl');
  const pairs=[['环境',info.name],['模型',info.model],['版本标识',info.image_id],['Python',info.python],
    ['预装依赖',Array.isArray(info.dependencies)?info.dependencies.join('、'):info.dependencies],
    ['控制接口',info.interface],['可用功能',info.controls?.join('、')],['坐标和单位',info.units],
    ['运行时限',info.seconds&&info.seconds+' 秒'],['临时空间',info.work_mib&&info.work_mib+' MiB'],
    ['高度／距原点',info.config?.max_altitude&&info.config.max_altitude+' / '+info.config.max_distance+' m'],
    ['实验时限',info.config?.duration&&info.config.duration+' 秒'],['示例',info.examples?.join('、')]];
  for(const [label,value] of pairs)if(value){dl.append(el('dt',label),el('dd',value));}
  const close=el('button','关闭');close.onclick=()=>dialog.close();dialog.append(dl,close);dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.append(dialog);dialog.showModal();close.focus();
}
