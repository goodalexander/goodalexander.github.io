addEventListener('DOMContentLoaded',()=>document.querySelectorAll('[data-tex]').forEach(el=>{
katex.render(el.dataset.tex,el,{displayMode:el.dataset.display==='true',throwOnError:false,trust:false});
}));
