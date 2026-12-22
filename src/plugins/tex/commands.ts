// KaTeX doesn't list what it knows. Braces show the arguments and what to draw
// in them. The common commands come first, in the order they are offered.
const common = `
frac{a}{b} sqrt{x} sum sum_{i}^{n} int int_{a}^{b} prod prod_{i}^{n} lim lim_{n}
alpha beta gamma delta epsilon varepsilon zeta eta theta lambda mu nu xi pi rho sigma tau phi varphi chi psi omega
Gamma Delta Theta Lambda Pi Sigma Phi Psi Omega
infty partial nabla in notin subset subseteq cup cap setminus emptyset times cdot cdots ldots dots
leq geq neq le ge ne ll gg approx equiv sim simeq cong propto pm mp mid to mapsto
rightarrow leftarrow Rightarrow Leftarrow leftrightarrow Leftrightarrow implies iff forall exists neg land lor
mathbb{R} mathcal{L} mathbf{x} mathrm{d} mathfrak{g} mathscr{F} text{ab} operatorname{f}
begin{} end{} left right langle rangle lvert rvert lVert rVert lfloor rfloor lceil rceil
hat{x} bar{x} tilde{x} vec{x} dot{x} ddot{x} overline{x} underline{x} widehat{xy} widetilde{xy}
log ln exp sin cos tan max min sup inf det dim ker gcd Pr ell hbar Re Im prime circ ast star oplus otimes perp parallel
quad qquad binom{n}{k} label{} eqref{} ref{} tag{} boxed{x} overbrace{x} underbrace{x} overset{a}{=} underset{a}{=}
limits displaystyle textbf{ab} textit{ab} boldsymbol{x} bm{x} not`

const rest = `
Alpha Beta Epsilon Zeta Eta Iota Kappa Mu Nu Omicron Rho Tau Upsilon Chi Xi iota kappa omicron upsilon
digamma vartheta varkappa varpi varrho varsigma varGamma varDelta varTheta varLambda varXi varPi varSigma varUpsilon varPhi varPsi varOmega
aleph beth gimel daleth imath jmath wp eth complement hslash Finv Game Bbbk R N Z Reals Complex natnums
arccos arcsin arctan arctg arcctg tg ctg cotg cosec arg argmax argmin cosh cot coth csc sec sinh tanh deg hom lg liminf limsup injlim projlim varinjlim varprojlim varliminf varlimsup plim bmod mod{n} pmod{n} pod{n} operatorname*{f}
iint iiint oint oiint oiiint coprod bigcup bigcap bigoplus bigotimes bigodot bigsqcup biguplus bigvee bigwedge smallint intop nolimits
div centerdot bullet cdotp dagger ddagger dag ddag Dagger wr amalg diamond Diamond lozenge blacklozenge odot ominus oslash boxplus boxminus boxtimes boxdot circledast circledcirc circleddash sqcap sqcup uplus vee wedge veebar barwedge doublebarwedge curlyvee curlywedge Cup Cap ltimes rtimes leftthreetimes rightthreetimes intercal dotplus divideontimes smallsetminus bigcirc bigtriangleup bigtriangledown
leqslant geqslant leqq geqq lesssim gtrsim lessapprox gtrapprox lessgtr gtrless lesseqgtr gtreqless lesseqqgtr gtreqqless lessdot gtrdot eqslantless eqslantgtr lll ggg nless ngtr nleq ngeq nleqslant ngeqslant nleqq ngeqq lneq gneq lneqq gneqq lnsim gnsim lnapprox gnapprox lvertneqq gvertneqq
prec succ preceq succeq preccurlyeq succcurlyeq precsim succsim precapprox succapprox curlyeqprec curlyeqsucc nprec nsucc npreceq nsucceq precneqq succneqq precnsim succnsim precnapprox succnapprox
supset supseteq subseteqq supseteqq Subset Supset sqsubset sqsupset sqsubseteq sqsupseteq subsetneq supsetneq subsetneqq supsetneqq varsubsetneq varsupsetneq varsubsetneqq varsupsetneqq nsubseteq nsupseteq nsubseteqq nsupseteqq ni notni owns
lt gt llless gggtr asymp doteq Doteq doteqdot fallingdotseq risingdotseq eqcirc circeq triangleq bumpeq Bumpeq backsim backsimeq eqsim thicksim thickapprox approxeq ncong nsim coloneqq eqqcolon Coloneqq Eqqcolon vcentcolon dblcolon coloneq Coloneq colon
models vdash dashv vDash Vdash Vvdash nvdash nvDash nVdash nVDash top bot nmid nparallel shortmid shortparallel nshortmid nshortparallel bowtie Join smile frown smallsmile smallfrown between pitchfork varpropto multimap therefore because backepsilon
vartriangle vartriangleleft vartriangleright trianglelefteq trianglerighteq ntriangleleft ntriangleright ntrianglelefteq ntrianglerighteq lhd rhd unlhd unrhd triangle triangledown triangleleft triangleright blacktriangle blacktriangledown blacktriangleleft blacktriangleright
gets uparrow downarrow updownarrow Uparrow Downarrow Updownarrow longrightarrow longleftarrow longleftrightarrow Longrightarrow Longleftarrow Longleftrightarrow longmapsto impliedby hookrightarrow hookleftarrow nearrow searrow swarrow nwarrow leadsto rightsquigarrow leftrightsquigarrow twoheadrightarrow twoheadleftarrow rightarrowtail leftarrowtail Rrightarrow Lleftarrow rightleftarrows leftrightarrows rightrightarrows leftleftarrows upuparrows downdownarrows rightleftharpoons leftrightharpoons rightharpoonup rightharpoondown leftharpoonup leftharpoondown upharpoonleft upharpoonright downharpoonleft downharpoonright restriction circlearrowleft circlearrowright curvearrowleft curvearrowright looparrowleft looparrowright Lsh Rsh dashrightarrow dashleftarrow nrightarrow nleftarrow nleftrightarrow nRightarrow nLeftarrow nLeftrightarrow mapsfrom
xrightarrow{ab} xleftarrow{ab} xRightarrow{ab} xLeftarrow{ab} xleftrightarrow{ab} xLeftrightarrow{ab} xhookrightarrow{ab} xhookleftarrow{ab} xmapsto{ab} xtwoheadrightarrow{ab} xtwoheadleftarrow{ab} xrightleftharpoons{ab} xlongequal{ab}
angle measuredangle sphericalangle square blacksquare Box surd flat natural sharp clubsuit diamondsuit heartsuit spadesuit checkmark maltese mho circledR bigstar backprime degree S P copyright pounds yen infin empty varnothing exist nexists lnot And
vdots ddots varvdots dotsb dotsc dotsi dotsm dotso
vert Vert backslash lbrace rbrace lbrack rbrack lparen rparen lBrace rBrace lgroup rgroup lmoustache rmoustache ulcorner urcorner llcorner lrcorner llbracket rrbracket lang rang middle big Big bigg Bigg bigl bigr Bigl Bigr biggl biggr Biggl Biggr bigm Bigm
acute{x} grave{x} breve{x} check{x} dddot{x} ddddot{x} mathring{x} widecheck{xy} overrightarrow{xy} overleftarrow{xy} overleftrightarrow{xy} underrightarrow{xy} underleftarrow{xy} underleftrightarrow{xy} Overrightarrow{xy} underbar{x} overbracket{x} underbracket{x} overgroup{x} undergroup{x} utilde{x}
dfrac{a}{b} tfrac{a}{b} cfrac{a}{b} dbinom{n}{k} tbinom{n}{k} stackrel{a}{=} substack{a} sqrt[3]{x} atop over choose
mathsf{x} mathtt{x} mathit{x} mathnormal{x} mathbin{x} mathrel{x} mathop{x} mathord{x} mathopen{x} mathclose{x} mathpunct{x} mathinner{x} bold{x} pmb{x} Bbb{R} frak{g} rm bf cal tt sf
textrm{ab} textsf{ab} texttt{ab} textnormal{ab} textup{ab} textmd{ab} emph{ab} hbox{ab} fbox{ab}
phantom{x} hphantom{x} vphantom{x} smash{x} mathstrut mathllap{x} mathrlap{x} mathclap{x} raisebox{0pt}{x} rule{1em}{1em} hspace{1em} vcenter{x}
cancel{x} bcancel{x} xcancel{x} sout{x} color{red} textcolor{red}{x} colorbox{red}{x} fcolorbox{red}{white}{x} href{}{x} url{}
textstyle scriptstyle scriptscriptstyle tiny small normalsize large Large LARGE huge Huge
bra{x} ket{x} braket{x} Bra{x} Ket{x} Set{x} tag*{} notag nonumber hline hdashline newline
enspace enskip thinspace medspace thickspace negthinspace space KaTeX LaTeX TeX`

export type Command = {
  /** Without the backslash and arguments. */
  name: string
  /** What to insert, with empty braces for the arguments. */
  text: string
  /** An example to draw. */
  sample: string
}

const read = (list: string) =>
  list
    .trim()
    .split(/\s+/)
    .map((sample): Command => ({
      name: sample.match(/^[a-zA-Z]+/)![0],
      text: '\\' + sample.replace(/\{[^{}]*\}/g, '{}'),
      sample: '\\' + sample,
    }))

export const commonCommands = read(common)
export const otherCommands = read(rest)
