// WAGO logo by WAGO, published as PD-textlogo on Wikimedia Commons:
// https://commons.wikimedia.org/wiki/File:Logo_WAGO_2020.svg
// Original paths and RGB color retained; the viewBox trims the outer whitespace.
/** `size` in pixels: 20 beside navigation labels, 16 (`size-4`) as a resource page section icon. */
export function WagoLogoIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="181.2 141.9 861 311"
      width={size}
      height={size}
      fill="#6EC800"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M748.4,287.6v19.7h27.6V325h-55.1v-55.1H839v-63H681.4c-13.1,0-23.6,10.6-23.6,23.6v133.9c0,13.1,10.6,23.6,23.6,23.6h133.9c13.1,0,23.6-10.6,23.6-23.6v-76.8L748.4,287.6L748.4,287.6z" />
      <path d="M1018.6,206.8H884.7c-13.1,0-23.6,10.6-23.6,23.6v133.9c0,13.1,10.6,23.6,23.6,23.6h133.9c13.1,0,23.6-10.6,23.6-23.6V230.4C1042.2,217.4,1031.6,206.8,1018.6,206.8 M979.2,325h-55.1v-55.1h55.1V325z" />
      <path d="M529.7,206.8L399.3,407.7h-22.6l29.3,45.2l96.7-45.2h-28.3l33.3-51.2h65V388h63V206.8L529.7,206.8L529.7,206.8z M528.2,325l44.5-68.5V325H528.2z" />
      <polygon points="256.1,388 310.8,303.8 310.8,388 386.5,388 517,187.1 537.4,187.1 508.1,141.9 411.3,187.1 441.1,187.1 373.8,290.7 373.8,206.8 298.7,206.8 244.2,290.6 244.2,206.8 181.2,206.8 181.2,388" />
    </svg>
  );
}
