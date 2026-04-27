/*
  NationShape — country silhouette, dark fill + contrasting border.
  No flag fill (dropped). The dark fill + outlined stroke reads clearly at
  the detail-page size and matches the BA palette without the visual noise
  of a patterned fill.

  Add a country: import the SVG component and extend the `nations` map.
*/

import Kazakhstan from "./nations/Kazakhstan";
import Brazil from "./nations/Brazil";
import China from "./nations/China";
import UnitedStates from "./nations/UnitedStates";
import Germany from "./nations/Germany";
import Chile from "./nations/Chile";
import Indonesia from "./nations/Indonesia";
import SouthAfrica from "./nations/SouthAfrica";
import Canada from "./nations/Canada";
import India from "./nations/India";
import Switzerland from "./nations/Switzerland";
import Peru from "./nations/Peru";
import Australia from "./nations/Australia";
import Zambia from "./nations/Zambia";
import CongoKinshasa from "./nations/CongoKinshasa";
import Zimbabwe from "./nations/Zimbabwe";
import Philippines from "./nations/Philippines";
import Ghana from "./nations/Ghana";
import Mexico from "./nations/Mexico";
import Russia from "./nations/Russia";

type NationComponent = React.ComponentType<{
  fill: string;
  stroke: string;
  strokeWidth?: number;
  className?: string;
}>;

const nations: Record<string, NationComponent> = {
  kz: Kazakhstan,
  br: Brazil,
  cn: China,
  us: UnitedStates,
  de: Germany,
  cl: Chile,
  id: Indonesia,
  za: SouthAfrica,
  ca: Canada,
  in: India,
  ch: Switzerland,
  pe: Peru,
  au: Australia,
  zm: Zambia,
  cd: CongoKinshasa,
  zw: Zimbabwe,
  ph: Philippines,
  gh: Ghana,
  mx: Mexico,
  ru: Russia,
};

export default function NationShape({
  countryCode,
  className,
}: {
  countryCode: string;
  className?: string;
}) {
  const key = countryCode.toLowerCase();
  const Component = nations[key];

  if (!Component) {
    return (
      <div className={className}>
        <div className="flex h-full w-full items-center justify-center font-mono text-sm text-bark/50">
          Shape for “{countryCode}” not yet wired up
        </div>
      </div>
    );
  }

  return (
    <Component
      className={className}
      fill="#2a241c"
      stroke="#463c2e"
      strokeWidth={14}
    />
  );
}
