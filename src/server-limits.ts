/** Plafond effectif : le plus bas de celui de l'utilisateur et de celui annoncé par le serveur (lot 29). */
export function capped(user: number, server: number | undefined): number {
  return server === undefined ? user : Math.min(user, server);
}
