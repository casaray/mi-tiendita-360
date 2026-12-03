# MI TIENDITA 360 — versión inicial para Android

Aplicación web progresiva (PWA), en español, pensada para una tiendita de abarrotes. No requiere licencia, suscripción ni cuenta para comenzar a usarla. Guarda los datos localmente en el navegador del teléfono y puede seguir trabajando sin internet después de la primera carga.

## Lo que ya funciona

- Alta de una o varias tienditas independientes en el mismo dispositivo.
- Acceso local con PIN del propietario y creación de empleados con PIN.
- Roles básicos: propietario (administra) y empleado (vende y consulta productos).
- Catálogo de productos: nombre, categoría, código de barras, unidad, precio, costo, existencia y mínimo.
- Punto de venta con búsqueda de productos, carrito, cantidades fraccionarias (por ejemplo, kg/litros), cálculo de cambio y cobro en efectivo, tarjeta o transferencia. Los lectores de código de barras tipo teclado pueden escribir el código en el buscador y pulsar Enter para agregar el artículo.
- Descuento automático de inventario al vender y alerta de existencias bajas.
- Apertura y cierre de caja con comparación de efectivo esperado contra efectivo contado.
- Registro de gastos por categoría y forma de pago.
- Reportes básicos de ventas, costo, utilidad bruta estimada, gastos y productos más vendidos.
- Respaldo y restauración manual en archivo JSON.
- Instalación en la pantalla de inicio de Android como PWA y caché de archivos para abrirla sin conexión.

## Importante: qué no está conectado todavía

Esta entrega es una **versión inicial local y utilizable en un solo dispositivo**. El esquema SQL de `supabase/schema.sql` prepara la base multi-negocio, usuarios, roles y políticas RLS para una siguiente etapa, pero la app todavía no sincroniza con Supabase ni comparte automáticamente datos entre teléfonos. Tampoco emite CFDI, factura global, ni se conecta a terminales bancarias. No debe presentarse como sistema fiscal ni como contabilidad formal.

Los PIN se almacenan como hash PBKDF2, pero la información comercial local no está cifrada de extremo a extremo. Usa el bloqueo de pantalla de Android y descarga respaldos periódicos. No borres los datos de Chrome ni desinstales la app sin tener un respaldo.

## Cómo publicarla gratis para instalarla en Android

La instalación PWA requiere servir los archivos desde una dirección HTTPS. No abras `index.html` directamente desde Descargas: el modo `file://` no permite instalar el service worker.

### Opción A: GitHub Pages (alojamiento estático gratuito)

1. En una computadora, descomprime `mi_tiendita_360.zip`.
2. Entra a <https://github.com/> y crea una cuenta gratuita o inicia sesión.
3. Crea un repositorio nuevo llamado `mi-tiendita-360`. Para esta prueba puede ser público.
4. Sube **el contenido** de la carpeta (no solo el ZIP): `index.html`, `app.js`, `styles.css`, `manifest.webmanifest`, `sw.js` y las carpetas `icons` y `supabase`.
5. En el repositorio abre **Settings → Pages**. En “Build and deployment”, elige “Deploy from a branch”, rama `main` y carpeta `/ (root)`. Guarda.
6. GitHub mostrará una dirección HTTPS parecida a `https://TU-USUARIO.github.io/mi-tiendita-360/`.
7. Abre esa dirección en Chrome en Android. Registra tu tiendita y crea tu PIN.
8. En Chrome toca el menú ⋮ y elige **Instalar y crear acceso directo** (o **Instalar app**, según la versión) y confirma **Instalar**.
9. Abre la app instalada. Entra una vez con internet para que se guarden los archivos; después puedes probar el modo avión.

GitHub Pages publica el contenido del repositorio. No subas datos reales de ventas, respaldos, claves ni información privada al repositorio. El código de esta aplicación no contiene datos de tienda.

### Opción B: servidor estático HTTPS

También se puede publicar el contenido de la carpeta en cualquier alojamiento estático que proporcione HTTPS. No requiere servidor dinámico para la versión local.

## Cómo usarla

1. **Crear negocio:** escribe el nombre de la tienda, tu nombre y un PIN de 4 a 8 dígitos.
2. **Abrir caja:** registra el fondo inicial de efectivo antes de comenzar a vender.
3. **Agregar productos:** entra a Productos → Agregar. Captura precio de venta, costo, existencia y mínimo.
4. **Vender:** entra a Vender, busca o toca cada artículo, ajusta cantidades y pulsa Cobrar venta.
5. **Registrar gastos:** entra a Caja → Registrar gasto. Selecciona la forma real de pago.
6. **Cerrar turno:** cuenta el efectivo y registra el total contado. La app te mostrará la diferencia.
7. **Respaldar:** en Ajustes → Descargar respaldo. Guarda el archivo fuera del teléfono o en un lugar seguro.

## Recomendación para una primera prueba

Crea una tienda de prueba, registra 5 productos ficticios, abre caja con $500, realiza dos ventas de prueba, registra un gasto y haz el corte. Revisa el inventario y el reporte. Cuando confirmes que el flujo te sirve, respalda y comienza a cargar los productos reales.

## Archivos principales

- `index.html`: estructura de la interfaz.
- `styles.css`: diseño adaptable a móvil y escritorio.
- `app.js`: lógica de ventas, inventario, caja, usuarios y base local IndexedDB.
- `manifest.webmanifest`: configuración de instalación PWA.
- `sw.js`: caché offline de los archivos de la aplicación.
- `icons/`: iconos de instalación.
- `supabase/schema.sql`: esquema inicial y políticas RLS de Supabase para la siguiente etapa.
