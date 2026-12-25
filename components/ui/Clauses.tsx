/** 书名连着书名号不拆开，不会出现行末「《猫」、行首「苑》」 */
const titles = (text: string) =>
  text.split(/(《[^》]*》)/).map((part, i) =>
    i % 2 ? (
      <span key={i} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );

/** 中文没有词间空格：按标点断成子句，换行只发生在子句之间，不把「古籍」「面相」从中间劈开。文字本身一字不改 */
export default function Clauses({ text }: { text: string }) {
  return text.split(/(?<=[，。；：])/).map((c) => (
    <span key={c} className="inline-block">
      {titles(c)}
    </span>
  ));
}
