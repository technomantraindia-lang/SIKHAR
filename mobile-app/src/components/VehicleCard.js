import { Image, StyleSheet, Text, View } from 'react-native';
import { Card, Pill, Plate } from './ui';
import { space, type } from '../theme';

// Only models we have a picture of. Any other vehicle is shown without one, never with the wrong car.
const PHOTOS = [
  [/tigor/i, require('../../assets/vehicle-tigor.jpg')],
  [/wagon\s*-?\s*r/i, require('../../assets/vehicle-wagonr.jpg')]
];

/** The driver's car: picture, number plate, model and status. `pills` is a list of { text, tone }. */
export default function VehicleCard({ registration, model, caption, emptyText, pills = [], children }) {
  const photo = PHOTOS.find(([pattern]) => pattern.test(model || ''))?.[1];
  return (
    <Card style={s.card}>
      {photo && registration ? <View style={s.photo}><Image source={photo} style={s.picture} resizeMode="cover" accessibilityIgnoresInvertColors /></View> : null}
      <View style={s.body}>
        <View style={s.head}>
          <View style={s.flex}>
            <Text style={type.heading}>{registration ? model || registration : emptyText}</Text>
            {caption ? <Text style={type.small}>{caption}</Text> : null}
          </View>
          {registration ? <Plate number={registration} /> : null}
        </View>
        {pills.length ? <View style={s.pills}>{pills.map(pill => <Pill key={pill.text} {...pill} />)}</View> : null}
        {children}
      </View>
    </Card>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1, minWidth: 130 },
  card: { padding: 0, overflow: 'hidden' },
  photo: { aspectRatio: 2.1, overflow: 'hidden' },
  picture: { width: '100%', height: '100%' },
  body: { padding: space.lg, gap: space.md },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md },
  pills: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg, rowGap: space.xs }
});
