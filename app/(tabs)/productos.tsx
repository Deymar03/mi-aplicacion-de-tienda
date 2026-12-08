import { ThemedView } from '@/components/themed-view';
import { TabHeader } from '@/components/tab-header';
import { ThemedText } from '@/components/themed-text';
import * as ImagePicker from 'expo-image-picker';
import {  Modal,ActivityIndicator,  StyleSheet,  ScrollView,  View,  TouchableOpacity,  TextInput,  Alert,  Image,} from 'react-native';
import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAuth } from '@/context/AuthContext';
import { useProducts } from '@/context/ProductContext';
import { useCart } from '@/context/CartContext';
import { useEffect, useState } from 'react';
import { mensajeDeError } from '@/utils/errores';
import { avisar } from '@/utils/avisos';
import { formatBs, formatFecha } from '@/utils/formato';
import { HistorialProducto } from '@/context/ProductContext';
import { useAnchoTarjeta } from '@/hooks/use-escala';
import { esUrlRemota, subirImagenProducto } from '@/utils/imagenes';

//*funciones
const CATEGORIAS = [
  'Alimentos',
  'Bebidas',
  'Limpieza',
  'Higiene',
  'Varios',
];



  //* funciones productos vendidos pide datos del BD
const calcularGanancias = (
  producto: any
) => {

  const compra =
    Number(
      producto.precioCompra || 0
    );

  const venta =
    Number(
      producto.precioVenta || 0
    );

  const stock =
    Number(
      producto.stock || 0
    );


  const vendidos =
    Number(
      producto.vendidos || 0
    );
//? esto son los calculos de ingreso y ganancia
  const gananciaUnidad =
    venta - compra;

  const gananciaStock =
    gananciaUnidad * stock;

  const gananciaVendida =
    gananciaUnidad * vendidos;

  return {
    gananciaUnidad,
    gananciaStock,
    gananciaVendida,
  };
};

//* funciones de pantalla esto es lo que vemos (la funcion princiál contiene todas las demas no alterar sin realizar un commit en github antes)

export default function ProductosScreen() {
  const colorScheme =
    useColorScheme();

  const colors =
    Colors[colorScheme ?? 'light'];

  const { user } = useAuth();



  const {
    productos,
    agregarProducto,
    actualizarStockPrecio,
    obtenerHistorial,
    eliminarProducto,
    siguienteCodigo,
    isLoading,
    errorCarga,
    recargarProductos,
  } = useProducts();

  const { agregarAlCarrito } =
    useCart();
    const [marca, setMarca] =
  useState('');

const [
  unidadMedida,
  setUnidadMedida,
] = useState('Unidad');

  const [
    selectedCategory,
    setSelectedCategory,
  ] = useState('');

  const [search, setSearch] =
    useState('');

  //* funciones de las proformas para recibos y datos de productos

  const [showForm, setShowForm] =
    useState(false);

  const [guardando, setGuardando] = useState(false);

  /** Agrega 1 unidad al carrito respetando el stock disponible. */
  const handleAgregarCarrito = (producto: any): boolean => {
    const resultado = agregarAlCarrito(producto, 1);
    if (!resultado.ok) {
      Alert.alert('No disponible', resultado.mensaje);
    }
    return resultado.ok;
  };

  const [nombre, setNombre] =
    useState('');

  const [
    descripcion,
    setDescripcion,
  ] = useState('');

  const [
    codigoProducto,
    setCodigoProducto,
  ] = useState('');

  const [categoria, setCategoria] =
    useState('');

  const [
    precioCompra,
    setPrecioCompra,
  ] = useState('');

  const [
    precioVenta,
    setPrecioVenta,
  ] = useState('');

  const [stock, setStock] =
    useState('');

  const [imagen, setImagen] =
  useState<string | null>(null);

  //* funciones para ver el card de productos

      const [
        detalleVisible,
        setDetalleVisible,
      ] = useState(false);

      const [
        productoDetalle,
        setProductoDetalle,
      ] = useState<any>(null);

  //* ventana "Stock / Precio" (reemplaza al antiguo botón Editar) + historial de precios
  const [ajusteProducto, setAjusteProducto] = useState<any>(null);
  const [ajusteAgregar, setAjusteAgregar] = useState('');
  const [ajusteCompra, setAjusteCompra] = useState('');
  const [ajusteVenta, setAjusteVenta] = useState('');
  const [ajusteMotivo, setAjusteMotivo] = useState('');
  const [ajusteGuardando, setAjusteGuardando] = useState(false);
  const [historial, setHistorial] = useState<HistorialProducto[] | null>(null);
  const [historialCargando, setHistorialCargando] = useState(false);
  const anchoTarjeta = useAnchoTarjeta();

  //! codigo de producto automatico no tocar mas

  useEffect(() => {
    if (!nombre || !categoria) return;

    // Vista previa del código (el definitivo se calcula contra la base de datos al guardar).
    setCodigoProducto(siguienteCodigo(categoria));

    const productoExistente =
      productos.find(
        (p) =>
          p.nombre
            .toLowerCase()
            .trim() ===
          nombre
            .toLowerCase()
            .trim()
      );

    if (productoExistente) {
      setDescripcion(
        productoExistente.descripcion ||
          ''
      );

      setCategoria(
        productoExistente.categoria
      );

      setPrecioCompra(
        String(
          productoExistente.precioCompra
        )
      );

      setPrecioVenta(
        String(
          productoExistente.precioVenta
        )
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nombre, categoria]);

  //todo filtrar productos por categoria

  const productosFiltrados =
    productos.filter((p: any) => {
      const matchCategoria =
        !selectedCategory ||
        p.categoria === selectedCategory;

      const matchBusqueda =
        p.nombre
          ?.toLowerCase()
          .includes(
            search.toLowerCase()
          ) ||
        p.codigoProducto
          ?.toLowerCase()
          .includes(
            search.toLowerCase()
          );

      if (user?.role === 'admin') {
        return (
          matchCategoria &&
          matchBusqueda &&
          p.activo !== false
        );
      }

      return (
        p.stock > 0 &&
        p.activo !== false &&
        matchCategoria &&
        matchBusqueda
      );
    });


  //* if para agregar productos nuevos

const handleAgregar = async () => {
  if (guardando) return;

  const compra = Number(precioCompra);
  const venta = Number(precioVenta);
  const cantidad = Number(stock);

  if (!nombre.trim() || !categoria || precioCompra === '' || precioVenta === '' || stock === '') {
    Alert.alert('Faltan datos', 'Completa nombre, categoría, precios y cantidad.');
    return;
  }

  if (!Number.isFinite(compra) || !Number.isFinite(venta) || compra < 0 || venta <= 0) {
    Alert.alert('Precios inválidos', 'Ingresa precios numéricos (el precio de venta debe ser mayor a 0).');
    return;
  }

  if (!Number.isInteger(cantidad) || cantidad < 0) {
    Alert.alert('Cantidad inválida', 'La cantidad debe ser un número entero (0 o más).');
    return;
  }

  setGuardando(true);
  try {
    // La imagen se sube a Supabase Storage para que la vean todos los usuarios.
    let imagenUrl = '';
    if (imagen) {
      try {
        imagenUrl = esUrlRemota(imagen) ? imagen : await subirImagenProducto(imagen);
      } catch (e) {
        console.warn('No se pudo subir la imagen:', e);
        Alert.alert(
          'Imagen no subida',
          'El producto se guardará sin imagen. Verifica que el bucket "product-images" exista en Supabase.'
        );
      }
    }

    await agregarProducto({
      nombre: nombre.trim(),
      categoria,
      descripcion,
      codigoProducto,
      marca,
      unidadMedida,
      imagenUrl,
      precioCompra: compra,
      precioVenta: venta,
      stock: cantidad,
      activo: true,
    });

    setNombre('');
    setDescripcion('');
    setCodigoProducto('');
    setCategoria('');
    setMarca('');
    setUnidadMedida('Unidad');
    setPrecioCompra('');
    setPrecioVenta('');
    setStock('');
    setImagen(null);

    Alert.alert('Éxito', 'Producto agregado');
  } catch (error) {
    console.warn('ERROR AGREGAR:', error);
    Alert.alert('No se pudo agregar', mensajeDeError(error));
  } finally {
    setGuardando(false);
  }
};

//* con esto podemos cargar una imagen desde local al momento de registrarlo

const seleccionarImagen =
  async () => {

    const permiso =
      await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!permiso.granted) {

      Alert.alert(
        'Permiso requerido',
        'Debes permitir acceso a la galería'
      );

      return;
    }

    const resultado =
      await ImagePicker.launchImageLibraryAsync({

        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

    if (
      !resultado.canceled
    ) {
      setImagen(
        resultado.assets[0].uri
      );
    }
};

  //! ajuste de stock y precio (guarda en la base de datos y deja registro en el historial)

const aNumero = (texto: string) => Number(texto.trim().replace(',', '.'));

const abrirAjuste = (prod: any) => {
  setAjusteProducto(prod);
  setAjusteAgregar('');
  setAjusteCompra(String(prod.precioCompra ?? 0));
  setAjusteVenta(String(prod.precioVenta ?? 0));
  setAjusteMotivo('');
  setHistorial(null);
};

const cargarHistorial = async () => {
  if (!ajusteProducto?.id) return;
  setHistorialCargando(true);
  try {
    setHistorial(await obtenerHistorial(ajusteProducto.id));
  } catch (error) {
    avisar('No se pudo cargar el historial', mensajeDeError(error));
  } finally {
    setHistorialCargando(false);
  }
};

const guardarAjuste = async () => {
  if (!ajusteProducto?.id || ajusteGuardando) return;

  const agregar = ajusteAgregar.trim() === '' ? 0 : aNumero(ajusteAgregar);
  const compra = aNumero(ajusteCompra);
  const venta = aNumero(ajusteVenta);

  if (!Number.isInteger(agregar)) {
    avisar('Cantidad inválida', 'Las unidades a agregar deben ser un número entero (usa signo − para restar).');
    return;
  }
  if (!Number.isFinite(compra) || !Number.isFinite(venta) || compra < 0 || venta <= 0) {
    avisar('Precios inválidos', 'Ingresa precios numéricos (el precio de venta debe ser mayor a 0).');
    return;
  }
  if (ajusteProducto.stock + agregar < 0) {
    avisar('Stock inválido', `El stock no puede quedar negativo (actual: ${ajusteProducto.stock}).`);
    return;
  }

  const cambioCompra = compra !== ajusteProducto.precioCompra;
  const cambioVenta = venta !== ajusteProducto.precioVenta;
  if (agregar === 0 && !cambioCompra && !cambioVenta) {
    avisar('Sin cambios', 'No modificaste el stock ni los precios.');
    return;
  }

  setAjusteGuardando(true);
  try {
    await actualizarStockPrecio(ajusteProducto.id, {
      agregar,
      precioCompra: cambioCompra ? compra : undefined,
      precioVenta: cambioVenta ? venta : undefined,
      motivo: ajusteMotivo,
    });
    setAjusteProducto(null);
    avisar('Guardado', 'El cambio quedó registrado en el historial del producto.');
  } catch (error) {
    avisar('No se pudo guardar', mensajeDeError(error));
  } finally {
    setAjusteGuardando(false);
  }
};

const etiquetaCampo = (campo: string) =>
  campo === 'precio_venta'
    ? 'Precio de venta'
    : campo === 'precio_compra'
      ? 'Precio de compra'
      : campo === 'stock'
        ? 'Stock'
        : campo === 'activo'
          ? 'Disponible'
          : campo === 'nombre'
            ? 'Nombre'
            : campo === 'categoria'
              ? 'Categoría'
              : campo;

const valorHistorial = (campo: string, valor: string | null) => {
  if (valor === null || valor === undefined) return '—';
  if (campo === 'precio_venta' || campo === 'precio_compra') return formatBs(valor);
  if (campo === 'activo') return valor === 'true' ? 'Sí' : 'No';
  return valor;
};

//* esto es la cart desplegable para poder ver los detalles del producto

const verProducto = (
  producto: any
) => {
  setProductoDetalle(producto);
  setDetalleVisible(true);
};
 //* esto sirve para eliminar productos o en caso esconderlos del usuario

const confirmarEliminar = (
  id: string
) => {
  Alert.alert(
    'Eliminar producto',
    '¿Deseas eliminar este producto?',
    [
      {
        text: 'Cancelar',
        style: 'cancel',
      },
      {
        text: 'Eliminar',
        style: 'destructive',

        onPress: async () => {
          try {
            await eliminarProducto(id);

            Alert.alert(
              'Éxito',
              'Producto eliminado'
            );
          } catch (error) {
            console.warn('ERROR ELIMINAR:', error);

            Alert.alert('No se pudo eliminar', mensajeDeError(error));
          }
        },
      },
    ]
  );
};

//* disposicion de los producos en pantalla

  return (
    <ThemedView style={styles.container}>
      <TabHeader title="Productos" />

<ScrollView contentContainerStyle={styles.contentContainer}>
  {/* BUSCADOR DE PRODUCTOS */}
  <TextInput
    placeholder="Buscar producto..."
    placeholderTextColor={colors.mutedText}
    value={search}
    onChangeText={setSearch}
    style={[
      styles.input,
      {
        color: colors.text,
        borderColor: colors.border,
        backgroundColor: colors.card,
      },
    ]}
  />

  {/* FILTRO DE CATEGORÍAS */}
  <ScrollView
    horizontal
    showsHorizontalScrollIndicator={false}
    style={styles.categoryScroll}
    contentContainerStyle={styles.categoryScrollContent}
  >
    <TouchableOpacity
      style={[
        styles.catBtn,
        !selectedCategory && {
          backgroundColor: colors.primary,
          borderColor: colors.primary,
        },
      ]}
      onPress={() => setSelectedCategory('')}
      activeOpacity={0.7}
    >
      <ThemedText
        style={[
          styles.toggleText,
          {
            color: !selectedCategory
              ? colors.primaryText
              : colors.text,
          },
        ]}
      >
        Todos
      </ThemedText>
    </TouchableOpacity>

    {CATEGORIAS.map((cat) => {
      const isSelected = selectedCategory === cat;

      return (
        <TouchableOpacity
          key={cat}
          style={[
            styles.catBtn,
            isSelected && {
              backgroundColor: colors.primary,
              borderColor: colors.primary,
            },
          ]}
          onPress={() => setSelectedCategory(cat)}
          activeOpacity={0.7}
        >
          <ThemedText
            style={[
              styles.toggleText,
              {
                color: isSelected
                  ? colors.primaryText
                  : colors.text,
              },
            ]}
          >
            {cat}
          </ThemedText>
        </TouchableOpacity>
      );
    })}
  </ScrollView>

  {/* FORMULARIO DE ADMINISTRADOR */}
  {user?.role === 'admin' && (
    <View style={styles.formContainer}>
      <TouchableOpacity
        style={[
          styles.toggleBtn,
          { backgroundColor: colors.primary },
        ]}
        onPress={() => setShowForm(!showForm)}
      >
        <ThemedText
          style={[
            styles.toggleText,
            { color: colors.actionText },
          ]}
        >
          {showForm
            ? '➖ Ocultar formulario'
            : '➕ Agregar producto'}
        </ThemedText>
      </TouchableOpacity>

      {showForm && (
        <View
          style={[
            styles.form,
            { backgroundColor: colors.card },
          ]}
        >
          <TextInput
            placeholder="Nombre producto"
            placeholderTextColor={colors.mutedText}
            value={nombre}
            onChangeText={setNombre}
            style={[
              styles.input,
              {
                color: colors.text,
                borderColor: colors.border,
                backgroundColor: colors.card,
              },
            ]}
          />

          <TextInput
            placeholder="Código automático"
            placeholderTextColor={colors.mutedText}
            value={codigoProducto}
            editable={false}
            style={[
              styles.input,
              {
                color: colors.text,
                borderColor: colors.border,
                backgroundColor: colors.card,
              },
            ]}
          />

          <TextInput
            placeholder="Marca"
            placeholderTextColor={colors.mutedText}
            value={marca}
            onChangeText={setMarca}
            style={[
              styles.input,
              {
                color: colors.text,
                borderColor: colors.border,
                backgroundColor: colors.card,
              },
            ]}
          />

          <TextInput
            placeholder="Unidad medida"
            placeholderTextColor={colors.mutedText}
            value={unidadMedida}
            onChangeText={setUnidadMedida}
            style={[
              styles.input,
              {
                color: colors.text,
                borderColor: colors.border,
                backgroundColor: colors.card,
              },
            ]}
          />

          <TouchableOpacity
            style={[
              styles.addBtn,
              { backgroundColor: colors.actionInfo },
            ]}
            onPress={seleccionarImagen}
          >
            <ThemedText style={{ color: colors.actionText }}>
              Seleccionar imagen
            </ThemedText>
          </TouchableOpacity>

          {imagen && (
            <Image
              source={{ uri: imagen }}
              style={{
                width: 120,
                height: 120,
                borderRadius: 12,
                alignSelf: 'center',
                marginVertical: 10,
              }}
            />
          )}

          <TextInput
            placeholder="Descripción"
            placeholderTextColor={colors.mutedText}
            value={descripcion}
            onChangeText={setDescripcion}
            style={[
              styles.input,
              {
                height: 90,
                color: colors.text,
                marginTop: 8,
                borderColor: colors.border,
                backgroundColor: colors.card,
              },
            ]}
            multiline
          />

          <View style={styles.categorias}>
            {CATEGORIAS.map((cat) => (
              <TouchableOpacity
                key={cat}
                style={[
                  styles.catBtn,
                  categoria === cat && {
                    backgroundColor: colors.primary,
                    borderColor: colors.primary,
                  },
                ]}
                onPress={() => setCategoria(cat)}
              >
                <ThemedText
                  style={{
                    color: categoria === cat ? colors.primaryText : colors.text,
                  }}
                >
                  {cat}
                </ThemedText>
              </TouchableOpacity>
            ))}
          </View>

          <TextInput
            placeholder="Precio compra"
            placeholderTextColor={colors.mutedText}
            value={precioCompra}
            onChangeText={setPrecioCompra}
            style={[
              styles.input,
              {
                color: colors.text,
                borderColor: colors.border,
                backgroundColor: colors.card,
              },
            ]}
            keyboardType="numeric"
          />

          <TextInput
            placeholder="Precio venta"
            placeholderTextColor={colors.mutedText}
            value={precioVenta}
            onChangeText={setPrecioVenta}
            style={[
              styles.input,
              {
                color: colors.text,
                borderColor: colors.border,
                backgroundColor: colors.card,
              },
            ]}
            keyboardType="numeric"
          />

          <TextInput
            placeholder="Cantidad"
            placeholderTextColor={colors.mutedText}
            value={stock}
            onChangeText={setStock}
            style={[
              styles.input,
              {
                color: colors.text,
                borderColor: colors.border,
                backgroundColor: colors.card,
              },
            ]}
            keyboardType="numeric"
          />

          <TouchableOpacity
            style={[
              styles.addBtn,
              { backgroundColor: colors.actionSuccess },
            ]}
            disabled={guardando}
            onPress={handleAgregar}
          >
            <ThemedText style={{ color: colors.actionText }}>
              {guardando ? 'Guardando...' : 'Guardar producto'}
            </ThemedText>
          </TouchableOpacity>
        </View>
      )}
    </View>
  )}

  {/* LISTA DE PRODUCTOS */}
  {errorCarga && (
    <TouchableOpacity
      onPress={recargarProductos}
      style={{ paddingVertical: 10 }}
    >
      <ThemedText style={{ color: colors.danger }}>
        ⚠️ {errorCarga} Toca para reintentar.
      </ThemedText>
    </TouchableOpacity>
  )}

  {isLoading && productos.length === 0 && (
    <ActivityIndicator
      size="large"
      color={colors.tint}
      style={{ marginVertical: 20 }}
    />
  )}

  {!isLoading && !errorCarga && productosFiltrados.length === 0 && (
    <ThemedText
      style={{
        textAlign: 'center',
        opacity: 0.7,
        marginVertical: 20,
      }}
    >
      No hay productos para mostrar.
    </ThemedText>
  )}

  <View style={styles.productGrid}>
    {productosFiltrados.map((producto: any) => (
      <View
        key={producto.id}
        style={[
          styles.productCard,
          { width: anchoTarjeta },
          { backgroundColor: colors.card },
        ]}
      >
        {producto.imagenUrl ? (
  <View style={styles.productImageContainer}>
    <Image
      source={{ uri: producto.imagenUrl }}
      style={styles.productImage}
      resizeMode="contain"
    />
  </View>
) : (
  <View style={styles.productImageContainer}>
    <ThemedText style={styles.noImageText}>
      Sin imagen
    </ThemedText>
  </View>
)}

        <View style={{ flex: 1 }}>
          <ThemedText style={styles.productName}>
            {producto.nombre}
          </ThemedText>

          {user?.role === 'admin' && (
            <View style={{ marginTop: 6 }}>
              <ThemedText
                style={[
                  styles.ganancia,
                  { color: colors.profit },
                ]}
              >
                Ganancia/unidad: Bs.{' '}
                {calcularGanancias(producto).gananciaUnidad.toFixed(2)}
              </ThemedText>

              <ThemedText style={styles.gananciaVendida}>
                Ganancia total: Bs.{' '}
                {calcularGanancias(producto).gananciaStock.toFixed(2)}
              </ThemedText>

              <ThemedText
                style={[
                  styles.price,
                  { color: colors.price },
                ]}
              >
                precio de Compra: Bs.{' '}
                {Number(producto.precioCompra).toFixed(2)}
              </ThemedText>
            </View>
          )}

          <ThemedText style={styles.price}>
            precio de venta Bs.{' '}
            {Number(producto.precioVenta).toFixed(2)}
          </ThemedText>

          <View
            style={{
              marginTop: 6,
              alignSelf: 'flex-start',
              paddingHorizontal: 8,
              paddingVertical: 4,
              borderRadius: 6,
              backgroundColor:
                producto.stock <= 5
                  ? colors.stockLowBackground
                  : colors.tableHeader,
            }}
          >
            <ThemedText
              style={{
                fontSize: 13,
                fontWeight: producto.stock <= 5 ? '700' : '400',
                color:
                  producto.stock <= 5
                    ? colors.stockLow
                    : colors.secondaryText,
              }}
            >
              Stock: {producto.stock}
              {producto.stock <= 10 ? ' · Stock bajo' : ''}
            </ThemedText>
          </View>
        </View>

        {user?.role === 'admin' ? (
          <View style={{ gap: 15 }}>
            <TouchableOpacity
              style={[
                styles.editBtn,
                { backgroundColor: colors.actionInfo },
              ]}
              onPress={() => abrirAjuste(producto)}
            >
              <ThemedText style={{ color: colors.actionText }}>
                Stock / Precios
              </ThemedText>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.deleteBtn,
                { backgroundColor: colors.actionDanger },
              ]}
              onPress={() => confirmarEliminar(producto.id)}
            >
              <ThemedText style={{ color: colors.actionText }}>
                Eliminar
              </ThemedText>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={{ gap: 8 }}>
            <TouchableOpacity
              style={[
                styles.viewBtn,
                {
                  backgroundColor: colors.primary,
                  borderColor: colors.primary,
                },
              ]}
              onPress={() => verProducto(producto)}
            >
              <ThemedText style={{ color: colors.primaryText }}>
                Ver producto
              </ThemedText>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.addBtn,
                { backgroundColor: colors.actionSuccess },
              ]}
              onPress={() => handleAgregarCarrito(producto)}
            >
              <ThemedText style={{ color: colors.primaryText }}>
                Agregar
              </ThemedText>
            </TouchableOpacity>
          </View>
        )}
      </View>
    ))}
  </View>
</ScrollView>

{/* MODAL: STOCK / PRECIO + HISTORIAL */}
<Modal
  visible={!!ajusteProducto}
  transparent={true}
  animationType="fade"
  statusBarTranslucent={true}
  onRequestClose={() => setAjusteProducto(null)}
>
  <View style={styles.modalOverlay}>
    <View style={[styles.modalContent, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <ScrollView showsVerticalScrollIndicator={true} keyboardShouldPersistTaps="handled">
        <ThemedText style={styles.modalTitle}>Aumentar stock / actualizar precios</ThemedText>

        {ajusteProducto && (
          <>
            <ThemedText style={{ fontWeight: '700', textAlign: 'center' }}>
              {ajusteProducto.nombre}
            </ThemedText>
            <ThemedText style={{ textAlign: 'center', color: colors.secondaryText, marginBottom: 12 }}>
              Stock actual: {ajusteProducto.stock} · Venta {formatBs(ajusteProducto.precioVenta)} · Compra{' '}
              {formatBs(ajusteProducto.precioCompra)}
            </ThemedText>

            <ThemedText style={{ color: colors.text, marginBottom: 4 }}>
              Unidades a agregar (con − para restar)
            </ThemedText>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.input }]}
              value={ajusteAgregar}
              onChangeText={setAjusteAgregar}
              keyboardType="numbers-and-punctuation"
              placeholder="Ej. 20"
              placeholderTextColor={colors.mutedText}
            />
            {ajusteAgregar.trim() !== '' && Number.isInteger(aNumero(ajusteAgregar)) && (
              <ThemedText style={{ color: colors.secondaryText, marginBottom: 6 }}>
                El stock quedará en {ajusteProducto.stock + aNumero(ajusteAgregar)}
              </ThemedText>
            )}

            <ThemedText style={{ color: colors.text, marginBottom: 4 }}>Precio de compra (Bs.)</ThemedText>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.input }]}
              value={ajusteCompra}
              onChangeText={setAjusteCompra}
              keyboardType="decimal-pad"
              placeholderTextColor={colors.mutedText}
            />

            <ThemedText style={{ color: colors.text, marginBottom: 4 }}>Precio de venta (Bs.)</ThemedText>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.input }]}
              value={ajusteVenta}
              onChangeText={setAjusteVenta}
              keyboardType="decimal-pad"
              placeholderTextColor={colors.mutedText}
            />

            {Number.isFinite(aNumero(ajusteVenta)) && Number.isFinite(aNumero(ajusteCompra)) && (
              <ThemedText
                style={{
                  marginBottom: 6,
                  color: aNumero(ajusteVenta) < aNumero(ajusteCompra) ? colors.stockLow : colors.profit,
                }}
              >
                Ganancia por unidad: {formatBs(aNumero(ajusteVenta) - aNumero(ajusteCompra))}
                {aNumero(ajusteVenta) < aNumero(ajusteCompra) ? ' (¡vendes por debajo del costo!)' : ''}
              </ThemedText>
            )}

            <ThemedText style={{ color: colors.text, marginBottom: 4 }}>Motivo (opcional)</ThemedText>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.input }]}
              value={ajusteMotivo}
              onChangeText={setAjusteMotivo}
              placeholder="Ej. Subió el precio del dólar / llegó pedido"
              placeholderTextColor={colors.mutedText}
            />

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.saveBtn, { backgroundColor: colors.actionSuccess, opacity: ajusteGuardando ? 0.6 : 1 }]}
                disabled={ajusteGuardando}
                onPress={guardarAjuste}
              >
                <ThemedText style={{ color: colors.actionText }}>
                  {ajusteGuardando ? 'Guardando…' : 'Guardar'}
                </ThemedText>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.cancelBtn, { backgroundColor: colors.actionDanger }]}
                onPress={() => setAjusteProducto(null)}
              >
                <ThemedText style={{ color: colors.actionText }}>Cancelar</ThemedText>
              </TouchableOpacity>
            </View>

            {/* Historial de precios y stock */}
            <TouchableOpacity
              style={[
                styles.cancelBtn,
                { backgroundColor: colors.tableHeader, borderColor: colors.border, marginTop: 14, flex: 0 },
              ]}
              onPress={cargarHistorial}
              disabled={historialCargando}
            >
              <ThemedText style={{ color: colors.text }}>
                {historialCargando ? 'Cargando…' : historial ? 'Actualizar historial' : 'Ver historial de precios'}
              </ThemedText>
            </TouchableOpacity>

            {historial && (
              <View style={{ marginTop: 10, gap: 8 }}>
                {historial.length === 0 ? (
                  <ThemedText style={{ color: colors.secondaryText, textAlign: 'center' }}>
                    Aún no hay cambios registrados.
                  </ThemedText>
                ) : (
                  historial.map((h) => (
                    <View
                      key={h.id}
                      style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 8 }}
                    >
                      <ThemedText style={{ fontWeight: '700' }}>
                        {etiquetaCampo(h.campo)}: {valorHistorial(h.campo, h.valor_anterior)} →{' '}
                        {valorHistorial(h.campo, h.valor_nuevo)}
                      </ThemedText>
                      <ThemedText style={{ fontSize: 12, color: colors.secondaryText }}>
                        {formatFecha(h.fecha)} · {h.usuario_nombre ?? 'Sistema'}
                        {h.motivo ? ` · ${h.motivo}` : ''}
                      </ThemedText>
                    </View>
                  ))
                )}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  </View>
</Modal>

{/* MODAL DE DETALLE DEL PRODUCTO */}
<Modal
  visible={detalleVisible && !!productoDetalle}
  transparent={true}
  animationType="fade"
  statusBarTranslucent={true}
  onRequestClose={() => setDetalleVisible(false)}
>
  <View style={styles.modalOverlay}>
    <View
      style={[
        styles.modalContent,
        { backgroundColor: colors.card },
      ]}
    >
      <ScrollView
        showsVerticalScrollIndicator={true}
        keyboardShouldPersistTaps="handled"
      >
        <ThemedText style={styles.modalTitle}>
          Información del producto
        </ThemedText>

        {productoDetalle?.imagenUrl ? (
  <View style={styles.detailImageContainer}>
    <Image
      source={{ uri: productoDetalle.imagenUrl }}
      style={styles.detailProductImage}
      resizeMode="contain"
    />
  </View>
) : null}

        <ThemedText style={styles.productName}>
          {productoDetalle?.nombre}
        </ThemedText>

        <ThemedText
          style={[
            styles.productInfo,
            { color: colors.secondaryText },
          ]}
        >
          Categoría: {productoDetalle?.categoria}
        </ThemedText>

        <ThemedText
          style={[
            styles.productInfo,
            { color: colors.secondaryText },
          ]}
        >
          Marca: {productoDetalle?.marca || 'Sin marca'}
        </ThemedText>

        <ThemedText
          style={[
            styles.productInfo,
            { color: colors.secondaryText },
          ]}
        >
          Unidad: {productoDetalle?.unidadMedida}
        </ThemedText>

        <ThemedText
          style={[
            styles.productInfo,
            { color: colors.secondaryText },
          ]}
        >
          codigo producto: {productoDetalle?.codigoProducto}
        </ThemedText>

        <ThemedText
          style={[
            styles.productInfo,
            { color: colors.secondaryText },
          ]}
        >
          cantidad disponible: {productoDetalle?.stock}
        </ThemedText>

        <ThemedText
          style={[
            styles.productInfo,
            {
              color: colors.secondaryText,
              marginTop: 10,
            },
          ]}
        >
          Descripción:
        </ThemedText>

        <ThemedText style={styles.productInfo}>
          {productoDetalle?.descripcion || 'Sin descripción'}
        </ThemedText>

        <ThemedText style={styles.price}>
          Bs.{' '}
          {Number(productoDetalle?.precioVenta ?? 0).toFixed(2)}
        </ThemedText>

        <View
          style={{
            flexDirection: 'row',
            gap: 10,
            marginTop: 15,
          }}
        >
          <TouchableOpacity
            style={[
              styles.addBtn,
              { backgroundColor: colors.actionSuccess },
            ]}
            onPress={() => {
              if (
                productoDetalle &&
                handleAgregarCarrito(productoDetalle)
              ) {
                setDetalleVisible(false);
              }
            }}
          >
            <ThemedText style={{ color: colors.primaryText }}>
              Agregar al carrito
            </ThemedText>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.cancelBtn,
              {
                backgroundColor: colors.actionDanger,
                borderColor: colors.actionDanger,
              },
            ]}
            onPress={() => setDetalleVisible(false)}
          >
            <ThemedText style={{ color: colors.primaryText }}>
              Cerrar
            </ThemedText>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  </View>
</Modal>
    </ThemedView>
  );
}




const styles = StyleSheet.create({
  container: {
    flex: 1,
  },

  contentContainer: {
    padding: 12,
    paddingBottom: 30,
    flexGrow: 1,
  },

  // FORMULARIO
  formContainer: {
    marginBottom: 15,
  },

  form: {
    marginBottom: 15,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },

  input: {
    borderWidth: 1,
    padding: 10,
    borderRadius: 8,
    marginBottom: 10,
    fontSize: 14,
  },

  categorias: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },

categoryScroll: {
  flexGrow: 0,
  flexShrink: 0,
  height: 44,
  marginBottom: 15,
},

categoryScrollContent: {
  flexDirection: 'row',
  alignItems: 'center',
  height: 44,
  paddingRight: 5,
},

catBtn: {
  height: 36,
  minHeight: 36,
  maxHeight: 36,
  paddingHorizontal: 14,
  borderRadius: 8,
  borderWidth: 1,
  borderColor: '#9CA3AF',
  justifyContent: 'center',
  alignItems: 'center',
  alignSelf: 'center',
  marginRight: 8,
  marginBottom: 0,
},


  // BOTÓN AGREGAR Y AGREGAR AL CARRITO
  addBtn: {
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 5,
    minHeight: 42,
  },

  // MOSTRAR FORMULARIO
  toggleBtn: {
    padding: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
    minHeight: 44,
  },

  toggleText: {
    fontWeight: '700',
    fontSize: 14,
  },

  // TARJETAS DE PRODUCTOS
  productCard: {
    width: '48%',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },

  productName: {
    fontWeight: '700',
    fontSize: 16,
    marginBottom: 5,
  },

  productInfo: {
    marginTop: 2,
    fontSize: 13,
  },

  productCompra: {
    fontWeight: '700',
    marginTop: 5,
  },

  price: {
    fontWeight: 'bold',
    fontSize: 16,
    marginTop: 8,
  },

  // BOTONES DE ADMINISTRADOR
  // EDITAR
  editBtn: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginTop: 5,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
  },

  // ELIMINAR
  deleteBtn: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
  },

  // MODALES
modalOverlay: {
  flex: 1,
  backgroundColor: 'rgba(0,0,0,0.7)',
  justifyContent: 'center',
  alignItems: 'center',
  paddingHorizontal: 15,
  paddingVertical: 20,
},

  modalContent: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 14,
    padding: 20,
    maxHeight: '85%',
    borderWidth: 1,
  },

  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 15,
    textAlign: 'center',
  },

  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 10,
  },

  // GUARDAR EDICIÓN
  saveBtn: {
    flex: 1,
    padding: 11,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 42,
  },

  // CANCELAR Y CERRAR
  cancelBtn: {
    flex: 1,
    padding: 11,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 42,
    borderWidth: 1,
  },


  // GANANCIAS
  ganancia: {
    fontWeight: '700',
    marginTop: 4,
  },

  gananciaVendida: {
    fontWeight: '700',
    marginTop: 4,
  },

  // DISTRIBUCIÓN DE PRODUCTOS
  productGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },


  // VER PRODUCTO
  viewBtn: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
    borderWidth: 1,
  },
  // CONTENEDOR DE IMÁGENES DE PRODUCTOS
productImageContainer: {
  width: '100%',
  height: 140,
  borderRadius: 12,
  backgroundColor: '#F3F4F6',
  overflow: 'hidden',
  justifyContent: 'center',
  alignItems: 'center',
  padding: 6,
  marginBottom: 10,
},

// IMAGEN DEL PRODUCTO
productImage: {
  width: '100%',
  height: '100%',
},

// TEXTO CUANDO NO EXISTE IMAGEN
noImageText: {
  color: '#9CA3AF',
  fontSize: 13,
  textAlign: 'center',
},

detailImageContainer: {
  width: '100%',
  height: 220,
  borderRadius: 12,
  backgroundColor: '#F3F4F6',
  overflow: 'hidden',
  justifyContent: 'center',
  alignItems: 'center',
  padding: 8,
  marginBottom: 15,
},

detailProductImage: {
  width: '100%',
  height: '100%',
},
});
