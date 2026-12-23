/** Fotos por coluna. As duas primeiras colunas são as que aparecem no celular. */
const COLUMNS = [
  ['casa-massa-camarao-molho', 'casa-bolo-decorado', 'casa-truta-cogumelos', 'vinho'],
  ['casa-camarao-baroa', 'varanda', 'casa-massa-camarao', 'salao-principal'],
  ['casa-truta-amendoas', 'casa-salao-espumante', 'casa-mignon-cogumelos', 'cerveja-artesanal'],
  ['casa-bolo-decorado', 'casa-massa-camarao', 'casa-truta-cogumelos', 'casa-camarao-baroa'],
  ['casa-mignon-cogumelos', 'vinho', 'casa-massa-camarao-molho', 'varanda'],
];

/**
 * Mural de fotos da casa em movimento contínuo, só de enfeite (fica fora do leitor de tela).
 * Cada coluna repete a sua lista e anda metade da altura, então o recomeço não aparece.
 */
export function PhotoWall() {
  return (
    <div aria-hidden="true" className="absolute inset-0 grid grid-cols-2 gap-2 overflow-hidden lg:grid-cols-5 lg:gap-3">
      {COLUMNS.map((photos, column) => (
        <div
          key={column}
          className={`mural ${column > 1 ? 'hidden lg:block' : ''}`}
          style={{ animationDuration: `${44 + column * 7}s`, animationDirection: column % 2 ? 'reverse' : 'normal' }}
        >
          {[...photos, ...photos].map((photo, i) => (
            <img
              key={i}
              src={`/fotos/${photo}.webp`}
              alt=""
              loading="lazy"
              className="mb-2 aspect-3/4 w-full rounded-2xl object-cover lg:mb-3"
            />
          ))}
        </div>
      ))}
    </div>
  );
}
