// The site design experiment without a visitor: the test picks the arm.
let air = false;

export function setAir(value) {
  air = value;
}

export async function airJourney() {
  return air;
}
