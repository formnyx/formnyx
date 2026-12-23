const front = document.getElementById("sample")
const back = document.getElementById("receipt")
function switchCard(showInbox) {
 front.hidden=showInbox
 back.hidden=!showInbox
 const heading=(showInbox?back:front).querySelector("h2")
 heading.tabIndex=-1
 heading.focus({preventScroll:true})
}
document.getElementById("try").addEventListener("click",()=>switchCard(true))
document.getElementById("again").addEventListener("click",()=>switchCard(false))
