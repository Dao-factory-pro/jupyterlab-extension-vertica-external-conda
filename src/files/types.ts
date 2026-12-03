/** Ecriture et lecture de fichiers sur le disque du serveur Jupyter (lot 9). */

export interface ISaveOptions {
  kind: 'csv' | 'sql';
  /** Debut du nom propose (`schema.objet_preview`, `requete`...), sans date ni extension. */
  baseName: string;
  text: string;
  /** Nombre de valeurs tronquees par le serveur, a signaler dans la notification (EXG-L9-04). */
  truncated?: number;
}

export interface IFileService {
  /** Demande le nom, ecrit dans le repertoire courant sans ecraser, notifie ; renvoie le chemin ou null. */
  saveText(options: ISaveOptions): Promise<string | null>;
  /** Affiche le selecteur de fichiers et renvoie le texte du fichier choisi, ou null. */
  pickSqlText(): Promise<string | null>;
}
