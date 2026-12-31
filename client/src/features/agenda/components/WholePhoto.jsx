import { useState } from 'react';

/** Lo ya sabido de cada foto: la que se vio en la portada no espera nada en la página del box. */
const known = new Map();

/** Una foto oscura lleva la letra clara: se mira cuánta luz hay arriba, donde va el nombre. */
function isDark(img) {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 16;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, 16, 16);
    const { data } = ctx.getImageData(0, 0, 16, 8);
    let light = 0;
    for (let i = 0; i < data.length; i += 4)
      light += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    return light / (data.length / 4) < 105;
  } catch {
    return false; // si no se puede leer, como las demás
  }
}

/**
 * Una foto que tapa todo su marco sin deformarse, siempre entera (lo que sobra lo recorta el marco): por eso necesita
 * sus proporciones, que quedan en --ar. Aparece recién cuando está cargada.
 */
export function WholePhoto({ photo, className = '', alt = '', ...rest }) {
  const [facts, setFacts] = useState(() => known.get(photo.id));
  const onLoad = ({ currentTarget: img }) => {
    if (!img.naturalWidth) return;
    if (!known.has(photo.id))
      known.set(photo.id, { ratio: img.naturalWidth / img.naturalHeight, dark: isDark(img) });
    setFacts(known.get(photo.id));
  };
  const cls = ['whole', facts && 'is-ready', facts?.dark && 'is-dark', className].filter(Boolean).join(' ');
  return (
    <div className={cls} style={{ '--ar': facts?.ratio ?? 1 }}>
      <img src={photo.src} alt={alt} draggable="false" onLoad={onLoad} {...rest} />
    </div>
  );
}
