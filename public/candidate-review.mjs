export function candidateReviewMarkup(project,escape){
 const photo=project.references?.find(r=>r.kind!=='floorplan')?.url||project.references?.[0]?.url;
 return `<aside class="candidate-review" aria-label="Review your reconstruction"><strong>Your scene needs your review</strong><p>${escape(project.qualityReview?.summary||'Compare this candidate with your original references. Geometry and dimensions remain estimates.')}</p><details><summary>Compare original and reconstruction</summary><div class="candidate-comparison">${photo?`<figure><img src="${escape(photo)}" alt="Original reference"><figcaption>Original reference</figcaption></figure>`:''}<figure><img src="${escape(project.scene.thumbnail)}" alt="Reconstructed candidate"><figcaption>Reconstructed candidate</figcaption></figure></div></details><p class="tiny">Only you can view this candidate. Accepting it records your decision; it does not change the automated review.</p><button type="button" class="button accent" id="accept-candidate">Accept this candidate</button><p id="candidate-review-status" role="status"></p></aside>`;
}
export function mountCandidateReview({host,project,api,escape,reload=()=>location.reload()}){
 const panel=document.createElement('div');panel.innerHTML=candidateReviewMarkup(project,escape);host.append(panel);
 const button=panel.querySelector('#accept-candidate'),status=panel.querySelector('#candidate-review-status');
 button.onclick=async()=>{button.disabled=true;try{await api('/api/projects/'+encodeURIComponent(project.id)+'/accept-candidate',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});reload();}catch(error){status.textContent=error.message;button.disabled=false;}};
 return panel;
}
