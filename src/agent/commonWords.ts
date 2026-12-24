import { fold } from '../search/words.ts'

// Words that say nothing about a topic, in English and German, and what people
// say while they think.
const common = new Set(
  fold(
    `a about actually after again all also always am an and any anyway are around as at basically be because been before being
    but by can cannot could did do does doing done down else even ever every for from get gets getting go goes going gone gonna
    got had has have having he her here him his how however i if in into is it its just kind kinda know let lets like lot made
    make makes many may maybe me mean might more most much must my need needs never new no not nothing now of off oh ok okay on
    once one only or other our out over own per perhaps please probably put quite rather really right said same say see she
    should since so some somehow someone something somewhere sort still stuff such sure than that the their them then there
    these they thing things think this those though thought through to today together too try two uh um under until up us use
    very want wanted wants was way we well went were what when where whether which while who whole why will with without wont
    would yes yet you your
    arent cant couldnt didnt doesnt dont hasnt havent hes ill im isnt ive shes shouldnt thats theres theyre theyve wasnt werent weve
    whats whos wouldnt youre ago almost already finally later past soon
    aber alle allem allen aller alles als also am an ander andere anderen auch auf aus bei beim bin bis bisschen bitte bist da
    dabei dafür damit danach dann daran darauf das dass davon dazu dein dem den denn der des dich die dies diese diesem diesen
    dieser dieses dir doch dort du durch ein eine einem einen einer eines einfach einmal er erst es etwas euch euer für ganz
    gar geht genau gerade gibt gleich gut hab habe haben hat hatte hatten heute hier hinter ich ihm ihn ihnen ihr ihre im immer
    in irgendwie ist ja jede jeden jeder jedes jetzt kann kannst kein keine keinen könnte können kommt lassen machen macht mal
    man mehr mein meine meinem meinen meiner mich mir mit möchte muss müssen nach nein nicht nichts nie noch nun nur ob oder
    ohne schon sehr sein seine seinen sich sie sind so sogar soll sollen sollte sollten sondern sonst über übrigens um und uns
    unser unter viel vielleicht vom von vor war waren warum was weil weiß weiter wenn wer werde werden wie wieder will wir wird
    wo wollen wollte wurde würde zu zum zur zwar zwei zwischen`,
  ).split(/\s+/),
)
/** Whether a word is one of them, as `fold` leaves it. */
export const isCommon = (word: string) => common.has(word)
