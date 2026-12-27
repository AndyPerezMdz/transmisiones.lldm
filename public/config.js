// Datos públicos de tu proyecto de Supabase (Project Settings → API Keys).
// La publishable key está hecha para ir en el navegador: la seguridad la ponen
// las políticas RLS de supabase/migrations. NUNCA pongas aquí la secret key.
//
// Si los dejas vacíos, la app arranca en modo demo (sin base de datos).
export const SUPABASE_URL = 'https://yufdhggeikaicukbiusm.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_IAPu7kXkfUyUingPbTq0fw_A0-xhsEl';

// ID de cliente de Google (Google Cloud → Google Auth Platform → Clientes). No es secreto: sirve para que
// la gente entre con su cuenta de YouTube y la app prepare y controle sus en vivo. Vacío: se oculta YouTube.
export const YT_CLIENT_ID = '867876906404-q7ts08ht83t1a742dohs050cdl906u7v.apps.googleusercontent.com';
